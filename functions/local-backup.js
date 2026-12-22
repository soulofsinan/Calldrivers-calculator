'use strict';
// Run manually using a personally authenticated Google Cloud ADC session.
// No service credentials, backup keys or data go into the public repository.
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const readline=require('node:readline');
const {Writable}=require('node:stream');
const {initializeApp,applicationDefault,deleteApp}=require('firebase-admin/app');
const {getFirestore,Timestamp,GeoPoint}=require('firebase-admin/firestore');
const {getAuth}=require('firebase-admin/auth');
const {snapshotArchive,applyArchive}=require('./backup')._test;
const C=require('./backup-core');
const project='call-drivers-app',iterations=600000,aad=Buffer.from('call-drivers-backup-v1');
function encrypt(data,password){
 if(typeof password!=='string'||password.length<12)throw Error('Use a backup passphrase of at least 12 characters.');
 const salt=crypto.randomBytes(16),iv=crypto.randomBytes(12),key=crypto.pbkdf2Sync(password,salt,iterations,32,'sha256');
 try{const c=crypto.createCipheriv('aes-256-gcm',key,iv);c.setAAD(aad);const bytes=Buffer.concat([c.update(data),c.final(),c.getAuthTag()]);return Buffer.from(JSON.stringify({format:'cd-backup-encrypted-v1',iterations,salt:salt.toString('base64'),iv:iv.toString('base64'),ciphertext:bytes.toString('base64')}));}finally{key.fill(0);}
}
function decrypt(data,password){
 if(data.length>Math.ceil(C.MAX_BYTES*4/3)+4096)throw Error('Backup is too large.');
 const e=JSON.parse(data.toString('utf8'));if(e.format!=='cd-backup-encrypted-v1'||e.iterations!==iterations)throw Error('Unknown backup format');
 const salt=Buffer.from(e.salt,'base64'),iv=Buffer.from(e.iv,'base64'),bytes=Buffer.from(e.ciphertext,'base64');
 if(salt.length!==16||iv.length!==12||bytes.length<17||bytes.length>C.MAX_BYTES+16)throw Error('Invalid encrypted backup');
 const key=crypto.pbkdf2Sync(password,salt,iterations,32,'sha256');
 try{const d=crypto.createDecipheriv('aes-256-gcm',key,iv);d.setAAD(aad);d.setAuthTag(bytes.subarray(-16));return Buffer.concat([d.update(bytes.subarray(0,-16)),d.final()]);}finally{key.fill(0);}
}
const ask=(question,secret=false)=>new Promise((resolve,reject)=>{
 if(!process.stdin.isTTY||!process.stdout.isTTY){reject(Error('Use an interactive terminal.'));return;}
 const output=new Writable({write(chunk,enc,cb){if(!secret)process.stdout.write(chunk);cb();}});
 if(secret)process.stdout.write(question);
 const rl=readline.createInterface({input:process.stdin,output,terminal:true});
 rl.on('SIGINT',()=>{rl.close();reject(Error('Cancelled'));});
 rl.question(secret?'':question,value=>{rl.close();if(secret)process.stdout.write('\n');resolve(value);});
});
async function main(){
 const [mode,rawPath]=process.argv.slice(2);
 if(!['backup','inspect','restore'].includes(mode)||!rawPath)throw Error('Use: node local-backup.js backup|inspect|restore /path/file.cdbackup');
 const file=path.resolve(rawPath);
 if(mode==='backup'&&fs.existsSync(file))throw Error('Output already exists. Choose a new file.');
 if(mode!=='backup'&&(!fs.existsSync(file)||!fs.statSync(file).isFile()))throw Error('Backup file not found.');
 const pw=await ask('Backup passphrase: ',true);
 if(mode==='backup'){const confirm=await ask('Repeat passphrase: ',true);if(confirm!==pw)throw Error('Passphrases do not match.');}
 if(mode==='inspect'||mode==='restore'){
  const bytes=decrypt(fs.readFileSync(file),pw),info=C.parseBackup(bytes,project,{Timestamp,GeoPoint});
  process.stdout.write('Verified backup: '+info.records.length+' restorable records, reference counter '+info.counter+'.\n');
  if(mode==='inspect')return;
  if(await ask('Restore will create missing records only in '+project+'. Type RESTORE MISSING DATA: ')!=='RESTORE MISSING DATA')throw Error('Cancelled.');
  // The operator's Google IAM permissions authorize server access; no
  // Firebase client passwords or service account keys are accepted.
  const app=initializeApp({credential:applicationDefault(),projectId:project});
  try{const svc={db:getFirestore(app),auth:getAuth(app),project};const result=await applyArchive('local-authorized-google-operator',path.basename(file),bytes,svc);console.log('Restored:',result.restored,'Preserved/skipped:',result.skipped);}
  finally{bytes.fill(0);await deleteApp(app);}
 }else{
  const app=initializeApp({credential:applicationDefault(),projectId:project});
  try{const bytes=await snapshotArchive({db:getFirestore(app),project});const result=encrypt(bytes,pw);fs.writeFileSync(file,result,{flag:'wx',mode:0o600});bytes.fill(0);console.log('Encrypted local backup saved:',file);}
  finally{await deleteApp(app);}
 }
}
if(require.main===module)main().catch(e=>{console.error('Backup operation failed:',e.message);process.exitCode=1;});
module.exports={encrypt,decrypt};

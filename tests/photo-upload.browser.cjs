// Exercises the actual Driver and Admin markup/modules, with Firestore mocked.
const {chromium}=require('playwright');
const fs=require('node:fs');
const assert=require('node:assert/strict');
(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROME_PATH});
  try{
    const p=await b.newPage({viewport:{width:390,height:740}});
    p.setDefaultTimeout(12000);
    const errors=[];
    p.on('pageerror',error=>errors.push(String(error)));
    const firebase=`
 export const EmailAuthProvider={credential:()=>{}},reauthenticateWithCredential=()=>{},verifyBeforeUpdateEmail=()=>{};
      export const Bytes={fromUint8Array:bytes=>({toUint8Array:()=>bytes})};
      export const doc=(_,...parts)=>parts.join('/');
      export const getDocFromServer=async path=>({data:()=>path.startsWith('adminProfiles/')?{username:'operator'}:undefined});
      export const updateDoc=async(ref,data)=>{window.photoWrites.push({ref,keys:Object.keys(data)});};
      export const serverTimestamp=()=>1,deleteField=()=>null;
      export const signInWithEmailAndPassword=()=>{},onAuthStateChanged=()=>{},sendEmailVerification=()=>{},
      sendPasswordResetEmail=()=>{},signOut=()=>{},reload=()=>{},runTransaction=()=>{},writeBatch=()=>{},
      collection=()=>{},onSnapshot=()=>{},setDoc=()=>{},deleteDoc=()=>{};
    `;
    await p.route('https://photos.test/**',async r=>{
      const pathname=new URL(r.request().url()).pathname;
      const file=pathname.endsWith('/')?pathname.slice(1)+'index.html':pathname.slice(1);
      if(file==='firebase.js')return r.fulfill({body:firebase,contentType:'application/javascript'});
      if(/\.(html|js|css)$/.test(file)&&fs.existsSync(file)){
        let body=fs.readFileSync(file,'utf8');
        if(file.endsWith('.html'))body=body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
        return r.fulfill({body,contentType:file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'application/javascript'});
      }
      return r.fulfill({status:404});
    });
    await p.goto('https://photos.test/');
    await p.evaluate(async()=>{
      const {onboarding}=await import('/profile.js');
      const user={uid:'driver',email:'driver@example.test',emailVerified:true};
      window.driverUI=onboarding({}, {currentUser:user});
      window.driverUI.render({status:'guest',username:'driver',profileComplete:false},user,true);
      document.querySelector('#boot').hidden=true;
      document.querySelector('#driverWorkspace').hidden=false;
      document.querySelector('#panel-profile').hidden=false;
    });
    await p.locator('#applyDriver').click();
    await p.locator('#optionalDocs summary').click();
    await p.getByLabel('Portrait (optional)',{exact:true}).setInputFiles('icon-512.png');
    await p.locator('#complete .cd-photo-card.has-selection').waitFor();
    const driverCard=p.locator('#complete .cd-photo-card').first();
    await driverCard.locator('img').waitFor();
    await p.getByRole('button',{name:'Remove selected portrait (optional)'}).click();
    assert.equal(await driverCard.locator('img').isVisible(),false);
    assert.equal(await p.locator('#portrait').evaluate(e=>e.files.length),0);
    await p.getByRole('button',{name:'Cancel application'}).click();
    const driverPhoto=p.getByLabel('Profile photo',{exact:true});
    await p.getByText('Edit profile',{exact:true}).click();
    await driverPhoto.setInputFiles('icon-512.png');
    await p.getByRole('button',{name:'Save profile photo'}).waitFor();
    await p.getByRole('button',{name:'Remove selected profile photo'}).click();
    assert.equal(await p.getByRole('button',{name:'Save profile photo'}).isVisible(),false);

    await p.goto('https://photos.test/admin/');
    await p.evaluate(async()=>{
      const {adminAccount}=await import('/admin/account.js');
      const user={uid:'admin',email:'admin@example.test',emailVerified:true};
      const auth={currentUser:user};
      window.photoWrites=[];
      document.querySelector('#boot').hidden=true;
      window.closeAdmin=adminAccount({},auth);
      window.reopen=()=>window.closeAdmin=adminAccount({},auth);
      document.querySelector('#adminAccountSettings').open=true;
    });
    await p.locator('#adminPhotoFile').setInputFiles('icon-512.png');
    await p.locator('#adminPhotoSave').waitFor();
    assert.equal(await p.evaluate(()=>window.photoWrites.length),0);
    await p.locator('#adminPhotoSave').click();
    await p.getByText('Profile photo saved.',{exact:true}).waitFor();
    assert.deepEqual(await p.evaluate(()=>window.photoWrites),[{ref:'adminProfiles/admin',keys:['photo','updatedAt']}]);
    await p.evaluate(()=>{window.closeAdmin();window.reopen();});
    await p.locator('#adminPhotoFile').setInputFiles('icon-512.png');
    assert.equal(await p.locator('#adminAccountSettings .cd-photo-card').count(),1);
    assert.deepEqual(errors,[]);
    console.log('390px Chromium verified driver onboarding/profile cards and admin photo explicit save, without production writes.');
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

'use strict';
const { initializeApp }=require('firebase-admin/app');
const {getFirestore}=require('firebase-admin/firestore');
const {getAuth}=require('firebase-admin/auth');
const {getMessaging}=require('firebase-admin/messaging');
const {onDocumentCreated,onDocumentWritten}=require('firebase-functions/v2/firestore');
initializeApp();
Object.assign(exports,require('./backup'));
Object.assign(exports,require('./push').registerPushFunctions({onDocumentCreated,onDocumentWritten,db:getFirestore(),auth:getAuth(),messaging:getMessaging(),region:'asia-south1'}));

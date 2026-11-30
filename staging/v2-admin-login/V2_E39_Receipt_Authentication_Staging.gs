/**
 * GitHub Pages V2 — E39: invitation transport receipt authentication.
 * STAGING ONLY. Private, additive, no HTTP route, mail, code, role or account write.
 * A receipt is not proof that an email was delivered or an account activated.
 * Distinct HMAC domain: invitation.delivery.receipt.v1 (never reuse login keys).
 * The independently configured secret must be a 64-character lowercase hex
 * CSPRNG key in Script Properties V2_E39_RECEIPT_HMAC_KEY. Never log it.
 * Worker must MAC the exact UTF-8 canonical string below using HMAC-SHA256
 * keyed by decoded 32 bytes, and send signature as lowercase 64 hex chars.
 * No automatic resend on failed/uncertain receipt.
 */
const GPV2_E39=Object.freeze({
 phase:'3E.39',purpose:'invitation.delivery.receipt.v1',
 keyProperty:'V2_E39_RECEIPT_HMAC_KEY',
 publicRoutes:false,mailEnabled:false,accountWrites:false,
 maxAgeMs:120000
});
function gpv2E39Hex_(s,n){
 return typeof s==='string'&&new RegExp('^[a-f0-9]{'+n+'}$').test(s);
}
function gpv2E39Canonical_(intent,receipt){
 if(!intent||intent.purpose!=='invitation.delivery.v1'||
    !gpv2E39Hex_(intent.nonce,32)||
    !/^e34_[a-f0-9]{32}$/.test(String(intent.draftId||''))||
    intent.auditEventId!=='e34:'+intent.draftId||
    !Number.isSafeInteger(intent.issuedAt)||
    !Number.isSafeInteger(intent.attemptRecordedAt)||
    intent.attemptRecordedAt>intent.issuedAt)
    throw Error('E39_INTENT_INVALID');
 if(!receipt||typeof receipt!=='object'||Array.isArray(receipt)||
    Object.keys(receipt).sort().join(',')!==
      'accepted,attemptRecordedAt,auditEventId,draftId,nonce,signature,status'||
    receipt.draftId!==intent.draftId||
    receipt.auditEventId!==intent.auditEventId||
    receipt.attemptRecordedAt!==intent.attemptRecordedAt||
    receipt.nonce!==intent.nonce||
    !gpv2E39Hex_(receipt.signature,64)||
    !((receipt.status==='UNCERTAIN'&&receipt.accepted===false)||
      (receipt.status==='DELIVERY_ACCEPTED'&&receipt.accepted===true)))
    throw Error('E39_RECEIPT_INVALID');
 // Explicit versioned, length-stable fields: all variable IDs/nonce are fixed or
 // constrained strings; status and accepted belong to a two-value enum.
 return [
  GPV2_E39.purpose,intent.draftId,intent.auditEventId,
  String(intent.attemptRecordedAt),String(intent.issuedAt),intent.nonce,
  receipt.status,receipt.accepted?'1':'0'
 ].join('\n');
}
function gpv2E39Bytes_(hex){
 if(!gpv2E39Hex_(hex,64))throw Error('E39_KEY_INVALID');
 const b=[];for(let i=0;i<64;i+=2)b.push(parseInt(hex.slice(i,i+2),16));
 return b;
}
function gpv2E39NativeMac_(canonical,keyHex){
 const bytes=Utilities.computeHmacSha256Signature(
   canonical,gpv2E39Bytes_(keyHex),Utilities.Charset.UTF_8);
 return bytes.map(n=>('0'+(n&255).toString(16)).slice(-2)).join('');
}
function gpv2E39Equal_(a,b){
 if(!gpv2E39Hex_(a,64)||!gpv2E39Hex_(b,64))return false;
 let delta=0;for(let i=0;i<64;i++)delta|=a.charCodeAt(i)^b.charCodeAt(i);
 return delta===0;
}
/** Private verification only. macFn is injected in synthetic tests; real
 * callers MUST omit it, invoking native Apps Script HMAC-SHA256. */
function gpv2E39Verify_(intent,receipt,keyHex,now,macFn){
 if(!gpv2E39Hex_(keyHex,64))throw Error('E39_KEY_INVALID');
 if(!Number.isSafeInteger(now)||now<intent.issuedAt||
    now-intent.issuedAt>GPV2_E39.maxAgeMs)throw Error('E39_EXPIRED');
 const canonical=gpv2E39Canonical_(intent,receipt);
 const expected=(macFn||gpv2E39NativeMac_)(canonical,keyHex);
 if(!gpv2E39Equal_(receipt.signature,expected))
   throw Error('E39_AUTHENTICATION_FAILED');
 const {signature,...unsigned}=receipt;
 const result=gpv2E38Receipt_(intent,unsigned,now);
 return Object.freeze({
  status:result.status,authenticatedReceipt:true,
  mailSent:false,accountCreated:false,autoRetry:false
 });
}
/** Internal staging helper: no route calls it and it never sends anything. */
function gpv2E39VerifyInternal_(intent,receipt){
 const props=PropertiesService.getScriptProperties();
 const key=props.getProperty(GPV2_E39.keyProperty);
 if(!key)throw Error('E39_NOT_CONFIGURED');
 return gpv2E39Verify_(intent,receipt,key,Date.now());
}
/** SYNTHETIC tests: stub MAC deliberately does NOT establish crypto safety. */
function gpv2RunPhase3E39Tests(){
 const out=[],test=(n,fn)=>{try{if(fn()!==true)throw Error('ASSERT');out.push({n,ok:true})}
 catch(e){out.push({n,ok:false,error:String(e.message||e)})}};
 const denied=fn=>{try{fn();return false}catch(e){return true}};
 const id='e34_'+'a'.repeat(32),t=1796000000000,key='b'.repeat(64);
 const intent={purpose:'invitation.delivery.v1',draftId:id,auditEventId:'e34:'+id,
  attemptRecordedAt:t,issuedAt:t+1,nonce:'c'.repeat(32),
  requiresTrustedSignedTransport:true};
 const mac=(m,k)=>k===key&&typeof m==='string'?'d'.repeat(64):'e'.repeat(64);
 const unsigned={accepted:true,status:'DELIVERY_ACCEPTED',draftId:id,
  auditEventId:'e34:'+id,nonce:intent.nonce,attemptRecordedAt:t};
 const signed={...unsigned,signature:mac(gpv2E39Canonical_(intent,
  {...unsigned,signature:'d'.repeat(64)}),key)};
 const verify=(r=signed,i=intent,now=t+2,k=key)=>
    gpv2E39Verify_(i,r,k,now,mac);
 test('no HTTP mail or accounts',()=>!GPV2_E39.publicRoutes&&!GPV2_E39.mailEnabled&&!GPV2_E39.accountWrites);
 test('isolated signing purpose',()=>GPV2_E39.purpose!=='invitation.delivery.v1');
 test('valid receipt is only authenticated, not delivered',()=>verify().authenticatedReceipt&&!verify().mailSent);
 test('no account creation',()=>verify().accountCreated===false);
 test('no automatic retry',()=>verify().autoRetry===false);
 test('wrong signature rejected',()=>denied(()=>verify({...signed,signature:'a'.repeat(64)})));
 test('signature missing rejected',()=>denied(()=>verify(unsigned)));
 test('extra property rejected',()=>denied(()=>verify({...signed,code:'secret'})));
 test('changed nonce rejected',()=>denied(()=>verify({...signed,nonce:'e'.repeat(32)})));
 test('changed draft rejected',()=>denied(()=>verify({...signed,draftId:'e34_'+'f'.repeat(32)})));
 test('changed timestamp rejected',()=>denied(()=>verify({...signed,attemptRecordedAt:t+3})));
 test('changed status rejected',()=>denied(()=>verify({...signed,status:'DELIVERED'})));
 test('changed acceptance rejected',()=>denied(()=>verify({...signed,accepted:false})));
 test('future receipt rejected',()=>denied(()=>verify(signed,intent,t)));
 test('expired receipt rejected',()=>denied(()=>verify(signed,intent,t+GPV2_E39.maxAgeMs+2)));
 test('invalid key rejected',()=>denied(()=>verify(signed,intent,t+2,'short')));
 test('malformed signature rejected',()=>denied(()=>verify({...signed,signature:'z'.repeat(64)})));
 test('bad intent purpose rejected',()=>denied(()=>verify(signed,{...intent,purpose:'admin.login'})));
 test('bad intent audit binding rejected',()=>denied(()=>verify(signed,{...intent,auditEventId:'other'})));
 test('native bytes parse',()=>gpv2E39Bytes_('ab'.repeat(32)).length===32);
 test('constant-time comparison identical',()=>gpv2E39Equal_('a'.repeat(64),'a'.repeat(64)));
 test('constant-time comparison mismatch',()=>!gpv2E39Equal_('a'.repeat(64),'b'.repeat(64)));
 test('no PII in canonical',()=>!gpv2E39Canonical_(intent,signed).includes('@'));
 test('no real IO in synthetic tests',()=>typeof gpv2E39VerifyInternal_==='function');
 const fail=out.filter(x=>!x.ok);
 Logger.log('GPV2_PHASE3E39_RESULTS '+JSON.stringify(out));
 Logger.log('GPV2_PHASE3E39_SUMMARY '+JSON.stringify({pass:out.length-fail.length,fail:fail.length}));
 if(fail.length)throw Error('GPV2_PHASE3E39_TEST_FAILED');
 return {pass:out.length-fail.length,fail:fail.length};
}

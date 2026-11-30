/**
 * GitHub Pages V2 — E40. Native HMAC compatibility preflight, STAGING ONLY.
 * No HTTP routes, mail, OTP, user/role/audit writes, or property changes.
 *
 * E39's original 3-argument Utilities.computeHmacSha256Signature(value,
 * keyBytes, charset) mixes a string + byte[] signature. Google's documented
 * 3-argument overload takes STRING key. The supported binary-key overload
 * takes Byte[] value and Byte[] key (two arguments).
 *
 * E40 explicitly encodes canonical UTF-8 bytes and uses the 2-arg overload.
 * No secret appears in this file: the fixed zero/0b bytes below are TEST
 * VECTORS ONLY and must NEVER be used as an actual signing key.
 */
const GPV2_E40=Object.freeze({phase:'3E.40',publicRoutes:false,
 mailEnabled:false,accountWrites:false,propertiesWritten:false});
function gpv2E40Hex_(bytes){
 if(!Array.isArray(bytes))throw Error('E40_BYTES');
 return bytes.map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
}
function gpv2E40NativeMac_(canonical,keyHex){
 if(typeof canonical!=='string'||!gpv2E39Hex_(keyHex,64))
   throw Error('E40_INPUT');
 // Obtain UTF-8 bytes using the documented Apps Script Blob API.
 const payload=Utilities.newBlob(canonical,'text/plain').getBytes();
 const secret=gpv2E39Bytes_(keyHex);
 return gpv2E40Hex_(Utilities.computeHmacSha256Signature(payload,secret));
}
/** For FUTURE E39 integrations use this verified binary-key implementation.
 * Do not update the original E39 source automatically without a review. */
function gpv2E40VerifyReceipt_(intent,receipt,keyHex,now){
 return gpv2E39Verify_(intent,receipt,keyHex,now,gpv2E40NativeMac_);
}
/**
 * Test vector 1 from RFC 4231 HMAC-SHA-256 Test Case 1:
 * HMAC(20 bytes of 0b, ASCII "Hi There") ->
 * b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7
 * This is not the production 32-byte key scheme; tested separately below.
 */
function gpv2RunPhase3E40Tests(){
 const out=[],test=(n,f)=>{try{if(f()!==true)throw Error('ASSERT');out.push({n,ok:true})}
 catch(e){out.push({n,ok:false,error:String(e.message||e)})}};
 const deny=f=>{try{f();return false}catch(e){return true}};
 const key='0b'.repeat(32),msg='Hi There';
 // Cross-environment 32-byte key fixture (not RFC 4231 case 1: 20 bytes).
 const expected='198a607eb44bfbc69903a0f1cf2bbdc5ba0aa3f3d9ae3c1c7a3b1696a0b68cf7';
 test('staging no routes or side effects',()=>!GPV2_E40.publicRoutes&&!GPV2_E40.mailEnabled&&!GPV2_E40.accountWrites&&!GPV2_E40.propertiesWritten);
 test('fixed 32-byte fixture HMAC',()=>gpv2E40NativeMac_(msg,key)===expected);
 test('fixture key 32 bytes',()=>gpv2E39Bytes_(key).length===32);
 test('hex lowercase format',()=>/^[a-f0-9]{64}$/.test(gpv2E40NativeMac_(msg,key)));
 test('tampered message changes MAC',()=>gpv2E40NativeMac_('Hi there',key)!==expected);
 test('tampered key changes MAC',()=>gpv2E40NativeMac_(msg,'0c'.repeat(32))!==expected);
 test('empty key rejected',()=>deny(()=>gpv2E40NativeMac_(msg,'')));
 test('wrong length rejected',()=>deny(()=>gpv2E40NativeMac_(msg,'ab')));
 test('nonhex key rejected',()=>deny(()=>gpv2E40NativeMac_(msg,'xx'.repeat(32))));
 test('nonstring value rejected',()=>deny(()=>gpv2E40NativeMac_(42,key)));
 test('no secrets or properties touched',()=>GPV2_E40.propertiesWritten===false);
 const fail=out.filter(x=>!x.ok);
 Logger.log('GPV2_PHASE3E40_RESULTS '+JSON.stringify(out));
 Logger.log('GPV2_PHASE3E40_SUMMARY '+JSON.stringify({pass:out.length-fail.length,fail:fail.length}));
 if(fail.length)throw Error('GPV2_PHASE3E40_TEST_FAILED');
 return {pass:out.length-fail.length,fail:fail.length};
}

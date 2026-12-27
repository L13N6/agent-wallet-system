'use strict';
const SECRET_FIELD_MARKERS=Object.freeze([
 'privatekey','secretkey','apikey','clientsecret','secretaccesskey','password',
 'passphrase','mnemonic','seed','recoveryphrase','recoverykey','walletsecret',
 'walletpassword','encryptedstore','ciphertext','keystore','keymaterial',
 'signingkey','rawtransaction','signedtransaction','bearertoken','accesstoken',
 'refreshtoken','authtoken','sessiontoken','authorization','credential','xpriv','xprv'
]);
const SECRET_FIELD_NAMES=new Set(['secret','token','auth','credentials']);
function normalizeFieldName(name){return String(name).replace(/[^a-z0-9]/gi,'').toLowerCase();}
function isSecretFieldName(name){
 const normalized=normalizeFieldName(name);
 return SECRET_FIELD_NAMES.has(normalized)||SECRET_FIELD_MARKERS.some(marker=>normalized.includes(marker));
}
module.exports={isSecretFieldName,normalizeFieldName};

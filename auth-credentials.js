'use strict';
const crypto=require('crypto');
const handlerCredentials=new WeakMap();
function credentialDigest(token,label){
 if(typeof token!=='string'||Buffer.byteLength(token,'utf8')<32)throw new TypeError(label+' must contain at least 32 UTF-8 bytes');
 return crypto.createHash('sha256').update(token,'utf8').digest();
}
function registerHandlerCredentials(handler,credentials){
 if(typeof handler!=='function')throw new TypeError('A handler function is required');
 if(!credentials||typeof credentials!=='object'||Array.isArray(credentials))throw new TypeError('Handler credentials must be an object');
 const digests=new Map();
 for(const [role,token]of Object.entries(credentials)){
  if(!['read','agent','execute'].includes(role))throw new TypeError('Unsupported handler credential role: '+role);
  digests.set(role,credentialDigest(token,role+' token'));
 }
 handlerCredentials.set(handler,digests);return handler;
}
function assertDistinctRemoteCredentials(readHandler,agentTransactionHandler){
 const read=handlerCredentials.get(readHandler),transaction=handlerCredentials.get(agentTransactionHandler);
 if(!read?.has('read'))throw new TypeError('readHandler must be created by createAgentApiHandler with its read bearer token');
 if(!transaction?.has('agent')||!transaction?.has('execute'))throw new TypeError('agentTransactionHandler must be created by createAgentTransactionHandler with agent and execution tokens');
 const digests=[read.get('read'),transaction.get('agent'),transaction.get('execute')];
 for(let i=0;i<digests.length;i++)for(let j=i+1;j<digests.length;j++){
  if(crypto.timingSafeEqual(digests[i],digests[j]))throw new TypeError('Remote API read, agent, and execution credentials must all be different');
 }
}
module.exports={registerHandlerCredentials,assertDistinctRemoteCredentials};

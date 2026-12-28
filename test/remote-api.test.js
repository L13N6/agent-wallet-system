'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createRemoteApiHandler}=require('../remote-api');
const {createAgentApiHandler}=require('../agent-api');
const {createAgentTransactionHandler}=require('../transaction-api');
const READ_TOKEN='read-token-with-at-least-32-bytes-for-testing';
const AGENT_TOKEN='agent-token-with-at-least-32-bytes-for-testing';
const EXECUTE_TOKEN='execute-token-with-at-least-32-bytes-for-testing';
const INTENT_ID='11111111-1111-4111-8111-111111111111';
function makeHandlers(tokens={}){
 const readToken=tokens.read||READ_TOKEN,agentToken=tokens.agent||AGENT_TOKEN,executeToken=tokens.execute||EXECUTE_TOKEN,calls=[];
 const readHandler=createAgentApiHandler({bearerToken:readToken,adapter:{wallets:{list:async()=>{calls.push('read');return [{name:'main'}];}}}});
 const service={
  createIntent:async({request})=>{calls.push('create');return {intentId:INTENT_ID,request};},
  getForAgent:async()=>{calls.push('status');return {intentId:INTENT_ID,status:'awaiting_approval'};},
  executeSensitiveWrite:async()=>{calls.push('execute');return {intentId:INTENT_ID,status:'submitted',approvalMethod:'runtime_sensitive_write_gate_unverified',transaction:{status:'submitted',txHash:'0x1234567890abcdef'}};}
 };
 const agentTransactionHandler=createAgentTransactionHandler({service,bearerToken:agentToken,executeBearerToken:executeToken,agentIdentity:'remote-api-test-agent'});
 return {readHandler,agentTransactionHandler,calls};
}
function event(method,path,token,extra={}){
 return {requestContext:{http:{method}},rawPath:path,headers:token?{authorization:'Bearer '+token}:{},...extra};
}
test('remote API router requires authenticated built-in read and transaction handlers',()=>{
 const handlers=makeHandlers();
 assert.throws(()=>createRemoteApiHandler({}),/readHandler/);
 assert.throws(()=>createRemoteApiHandler({readHandler:handlers.readHandler}),/agentTransactionHandler/);
 assert.throws(()=>createRemoteApiHandler({readHandler:async()=>({}),agentTransactionHandler:async()=>({})}),/created by createAgentApiHandler/);
});
test('remote API router requires read, agent, and execution credentials to be pairwise distinct',()=>{
 assert.throws(()=>createRemoteApiHandler(makeHandlers({read:AGENT_TOKEN})),/all be different/);
 assert.throws(()=>createRemoteApiHandler(makeHandlers({read:EXECUTE_TOKEN})),/all be different/);
 assert.throws(()=>createRemoteApiHandler(makeHandlers({agent:EXECUTE_TOKEN})),/must be different/);
});
test('remote API router dispatches read, prepare, status, and execute routes with scoped credentials',async()=>{
 const handlers=makeHandlers(),router=createRemoteApiHandler(handlers);
 const read=await router(event('GET','/v1/wallets',READ_TOKEN));
 assert.equal(read.statusCode,200);assert.deepEqual(JSON.parse(read.body).data,[{name:'main'}]);
 const create=await router(event('POST','/v1/transaction-intents',AGENT_TOKEN,{headers:{authorization:'Bearer '+AGENT_TOKEN,'idempotency-key':'router-test-idempotency-001'},body:JSON.stringify({operation:'test'})}));
 assert.equal(create.statusCode,201);
 assert.equal((await router(event('GET','/v1/transaction-intents/'+INTENT_ID,AGENT_TOKEN))).statusCode,200);
 const execute=await router(event('POST','/v1/transaction-intents/'+INTENT_ID+'/execute',EXECUTE_TOKEN,{body:JSON.stringify({approvalDecision:'approve',approvalEventId:'remote-api-user-event-1',approvedSummary:{walletName:'main'}})}));
 assert.equal(execute.statusCode,200);assert.deepEqual(handlers.calls,['read','create','status','execute']);
});
test('remote API malformed transaction paths never fall through to read handler',async()=>{
 const handlers=makeHandlers(),router=createRemoteApiHandler(handlers);
 const malformed=await router(event('GET','/v1/transaction-intents/not-a-uuid',AGENT_TOKEN));
 assert.equal(malformed.statusCode,404);assert.equal(JSON.parse(malformed.body).data.error,'Resource not found');
 const trailing=await router(event('POST','/v1/transaction-intents/',AGENT_TOKEN));
 assert.equal(trailing.statusCode,404);assert.deepEqual(handlers.calls,[]);
});
test('remote API routes owner and conversation namespaces to dedicated handlers',async()=>{
 const handlers=makeHandlers(),router=createRemoteApiHandler({...handlers,ownerApprovalHandler:async()=>({statusCode:200,body:'owner'}),conversationReplyHandler:async()=>({statusCode:200,body:'conversation'})});
 assert.equal((await router(event('GET','/v1/owner/transaction-intents/not-a-uuid'))).body,'owner');
 assert.equal((await router(event('POST','/v1/owner/conversation-replies/extra'))).body,'conversation');
 assert.deepEqual(handlers.calls,[]);
});
test('remote API router fails closed when optional owner handlers are not configured',async()=>{
 const router=createRemoteApiHandler(makeHandlers());
 const owner=await router(event('POST','/v1/owner/transaction-intents/'+INTENT_ID+'/approve'));
 const conversation=await router(event('POST','/v1/owner/conversation-replies'));
 assert.equal(owner.statusCode,503);assert.equal(conversation.statusCode,503);
 assert.equal(JSON.parse(owner.body).error,'Owner approval endpoint is not configured');
});
test('router keeps unexpected API versions out of valid read endpoints',async()=>{
 const router=createRemoteApiHandler(makeHandlers());
 assert.equal((await router(event('GET','/anything/wallets',READ_TOKEN))).statusCode,404);
});

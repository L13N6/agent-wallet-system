'use strict';

const localAgent = require('./local-agent-mcp-server');

function createMuseMcpServer(input) {
  return localAgent.createLocalAgentMcpServer(input);
}

if (require.main === module) {
  localAgent.main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  createMuseMcpServer,
  createLocalAgentMcpServer: localAgent.createLocalAgentMcpServer,
  configureLocalWorkspaceStorage: localAgent.configureLocalWorkspaceStorage,
  promptLocalAgentPassword: localAgent.promptLocalAgentPassword,
  serializeResult: localAgent.serializeResult,
  serializeRecoveryResult: localAgent.serializeRecoveryResult,
  tools: localAgent.tools,
  main: localAgent.main
};

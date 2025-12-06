import type { AgentSDKConfig } from "agent-sdk";

/**
 * Avalanche Fuji Testnet Configuration
 * Using deployed ERC-8004 contracts and x402 facilitator
 */
export const fujiConfig: AgentSDKConfig = {
  defaultNetwork: "fuji",
  networks: {
    fuji: {
      name: "fuji",
      chainId: 43113,
      rpcUrl: "https://api.avax-test.network/ext/bc/C/rpc",
      erc8004: {
        identityRegistry: "0x96eF5c6941d5f8dfB4a39F44E9238b85F01F4d29",
        reputationRegistry: "0xDC61Ea0B4DC6f156F72b62e59860303a4753033F",
        validationRegistry: "0x467363Bd781AbbABB089161780649C86F6B0271B",
      },
      x402: {
        facilitatorUrl: "http://testnet.0xgasless.com",
        // defaultToken: '0x40dAE5db31DD56F1103Dd9153bd806E00A2f07BA', // USDC on Fuji
        defaultToken: "0x5425890298aed601595a70AB815c96711a31Bc65", // USDC on Fuji
        domainName: "A402",
        domainVersion: "1",
        verifyingContract: "0x8BD697733c31293Be2327026d01aE393Ab2675C4",
      },
    },
  },
};

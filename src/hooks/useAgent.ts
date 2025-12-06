import { useState, useCallback } from "react";
import { AgentSDK } from "agent-sdk";
import { AgentState, AgentMessage, TransactionLog } from "../types/agent";
import { fujiConfig } from "../config/fuji";
import { callOpenRouter, OpenRouterMessage } from "../services/openrouter";

export function useAgent(name: "agentA" | "agentB", privateKey: string) {
  // Ensure private key has 0x prefix
  const normalizedKey =
    privateKey && !privateKey.startsWith("0x") ? `0x${privateKey}` : privateKey;

  const [sdk] = useState(() => {
    if (!normalizedKey) {
      console.warn(`${name}: No private key provided`);
      return new AgentSDK(fujiConfig);
    }
    return new AgentSDK({ ...fujiConfig, privateKey: normalizedKey });
  });
  const [state, setState] = useState<AgentState>({
    id: null,
    domain: null,
    address: "",
    registered: false,
    balance: "0",
    reputation: { totalFeedback: 0, averageScore: 0 },
    isValidator: false,
    stakedAmount: "0",
  });
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [transactions, setTransactions] = useState<TransactionLog[]>([]);

  const initialize = useCallback(async () => {
    try {
      const wallet = sdk.getWallet();
      const address = await wallet.getAddress();
      setState((prev) => ({ ...prev, address }));

      // Check if agent is already registered
      const identity = sdk.erc8004.identity("fuji");
      const agentIds = await identity.resolveByAddress(address);

      if (agentIds.length > 0) {
        const agentId = agentIds[0];
        const agentInfo = await identity.getAgent(agentId);
        if (agentInfo) {
          setState((prev) => ({
            ...prev,
            id: agentId,
            domain: agentInfo.domain || null,
            registered: true,
          }));
        }
      }
    } catch (error) {
      console.error(`Error initializing ${name}:`, error);
    }
  }, [sdk, name]);

  const addMessage = useCallback(
    (msg: Omit<AgentMessage, "id" | "timestamp">) => {
      const newMessage: AgentMessage = {
        ...msg,
        id: `${Date.now()}-${Math.random()}`,
        timestamp: new Date(),
      };
      console.log(`📨 [${name}] Message added:`, {
        type: newMessage.type,
        from: newMessage.from,
        to: newMessage.to,
        status: newMessage.status,
        hasTxHash: !!newMessage.txHash,
        preview: newMessage.message.substring(0, 50) + "...",
      });
      setMessages((prev) => [...prev, newMessage]);
      return newMessage;
    },
    [name]
  );

  const addTransaction = useCallback(
    (tx: Omit<TransactionLog, "id" | "timestamp">) => {
      const newTx: TransactionLog = {
        ...tx,
        id: `${Date.now()}-${Math.random()}`,
        timestamp: new Date(),
      };
      console.log(`📝 [${name}] Transaction added:`, {
        type: newTx.type,
        from: newTx.from,
        to: newTx.to,
        status: newTx.status,
        hash: newTx.txHash,
        details: newTx.details,
        timestamp: newTx.timestamp.toISOString(),
      });
      setTransactions((prev) => [...prev, newTx]);
    },
    [name]
  );

  const updateTransaction = useCallback(
    (txHash: string, status: "success" | "failed") => {
      console.log(`🔄 [${name}] Transaction updated:`, {
        hash: txHash,
        newStatus: status,
      });
      setTransactions((prev) =>
        prev.map((tx) => {
          if (tx.txHash === txHash) {
            console.log(
              `  ✅ Updated transaction ${txHash.slice(0, 10)}... from ${
                tx.status
              } to ${status}`
            );
            return { ...tx, status };
          }
          return tx;
        })
      );
    },
    [name]
  );

  const register = useCallback(async () => {
    try {
      // Verify wallet is accessible
      const wallet = sdk.getWallet();
      const address = await wallet.getAddress();
      console.log(`${name} wallet address:`, address);

      const identity = sdk.erc8004.identity("fuji");
      const domain = `${name}-${Date.now()}`;
      const agentCardURI = `ipfs://Qm${name}Example123`;

      console.log(`${name} registering with domain:`, domain);

      const tx = await identity.newAgent(domain, agentCardURI, {
        value: BigInt("5000000000000000"), // 0.005 AVAX
      });

      console.log(`${name} registration TX:`, tx.hash);

      addTransaction({
        type: "register",
        from: name,
        txHash: tx.hash,
        status: "pending",
        details: `Registering agent with domain: ${domain}`,
      });

      console.log(`⏳ [${name}] Waiting for transaction confirmation...`);
      const receipt = await tx.wait();
      if (receipt) {
        console.log(`✅ [${name}] Transaction confirmed!`, {
          blockNumber: receipt.blockNumber,
          gasUsed: receipt.gasUsed?.toString(),
          status: receipt.status,
        });
      }

      const agentInfo = await identity.resolveByDomain(domain);
      if (agentInfo) {
        console.log(`✅ [${name}] Agent registered successfully:`, {
          id: agentInfo.tokenId,
          domain: domain,
          owner: agentInfo.owner,
        });
        setState((prev) => ({
          ...prev,
          id: agentInfo.tokenId,
          domain: domain,
          registered: true,
        }));

        updateTransaction(tx.hash, "success");
        addMessage({
          from: name,
          to: name,
          message: `✅ Successfully registered as agent! ID: ${agentInfo.tokenId}`,
          type: "transaction",
          txHash: tx.hash,
          status: "success",
        });
      }
    } catch (error: any) {
      console.error(`\n❌ [${name}] Registration Error:`, {
        errorType: error.constructor.name,
        message: error.message,
        code: error.code,
        stack: error.stack,
      });
      const errorMsg = error.message || String(error);
      addMessage({
        from: name,
        to: name,
        message: `❌ Registration failed: ${errorMsg}`,
        type: "transaction",
        status: "failed",
      });

      // Add failed transaction
      if (error.transaction?.hash) {
        addTransaction({
          type: "register",
          from: name,
          txHash: error.transaction.hash,
          status: "failed",
          details: `Registration failed: ${errorMsg}`,
        });
      }
    }
  }, [sdk, name, addMessage, addTransaction]);

  const sendPayment = useCallback(
    async (toAddress: string, amount: string) => {
      console.log(
        `\n💳 [${name}] ========== Payment Process Started ==========`
      );
      console.log(`📍 Recipient: ${toAddress}`);
      console.log(
        `💵 Amount: ${amount} (${(Number(amount) / 1e6).toFixed(6)} USDC)`
      );

      try {
        const facilitator = sdk.getFacilitator("fuji");
        const network = sdk.getNetwork("fuji");
        console.log(
          `🌐 Network: ${network.name} (Chain ID: ${network.chainId})`
        );
        console.log(`🔗 Facilitator URL: ${network.x402?.facilitatorUrl}`);

        // Approve relayer if needed
        const provider = sdk.getProvider("fuji");
        const wallet = sdk.getWallet();
        const tokenAddress = network.x402?.defaultToken || "";
        const relayerAddress = network.x402?.verifyingContract || "";

        console.log(`🔐 Checking token approval...`);
        console.log(`  Token: ${tokenAddress}`);
        console.log(`  Relayer: ${relayerAddress}`);

        if (tokenAddress && relayerAddress) {
          const { Contract } = await import("ethers");
          const tokenABI = [
            "function allowance(address owner, address spender) view returns (uint256)",
            "function approve(address spender, uint256 amount) returns (bool)",
            "function balanceOf(address owner) view returns (uint256)",
            "function decimals() view returns (uint8)",
          ];
          const tokenContract = new Contract(
            tokenAddress,
            tokenABI,
            wallet.connect(provider)
          );
          const walletAddress = await wallet.getAddress();

          // Check balance first
          const balance = await tokenContract.balanceOf(walletAddress);
          const decimals = await tokenContract.decimals();
          const requiredAmount = BigInt(amount);

          console.log(`💰 Balance check:`);
          console.log(
            `  Current balance: ${balance.toString()} (${(
              Number(balance) /
              10 ** Number(decimals)
            ).toFixed(6)} USDC)`
          );
          console.log(
            `  Required amount: ${requiredAmount.toString()} (${(
              Number(requiredAmount) /
              10 ** Number(decimals)
            ).toFixed(6)} USDC)`
          );

          if (balance < requiredAmount) {
            const errorMsg = `Insufficient balance! Need ${(
              Number(requiredAmount) /
              10 ** Number(decimals)
            ).toFixed(6)} USDC but only have ${(
              Number(balance) /
              10 ** Number(decimals)
            ).toFixed(6)} USDC`;
            console.error(`  ❌ ${errorMsg}`);
            throw new Error(errorMsg);
          }
          console.log(`  ✅ Sufficient balance`);

          // Check allowance
          const currentAllowance = await tokenContract.allowance(
            walletAddress,
            relayerAddress
          );
          console.log(`🔐 Allowance check:`);
          console.log(
            `  Current allowance: ${currentAllowance.toString()} (${(
              Number(currentAllowance) /
              10 ** Number(decimals)
            ).toFixed(6)} USDC)`
          );
          console.log(
            `  Required amount: ${requiredAmount.toString()} (${(
              Number(requiredAmount) /
              10 ** Number(decimals)
            ).toFixed(6)} USDC)`
          );

          if (currentAllowance < requiredAmount) {
            console.log(`  ⚠️ Insufficient allowance, approving...`);
            const approveTx = await tokenContract.approve(
              relayerAddress,
              "0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
            );
            console.log(`  📝 Approval TX: ${approveTx.hash}`);
            const approveReceipt = await approveTx.wait();
            if (approveReceipt) {
              console.log(
                `  ✅ Approval confirmed in block: ${approveReceipt.blockNumber}`
              );
            }
          } else {
            console.log(`  ✅ Sufficient allowance`);
          }
        }

        const requirements = {
          scheme: "exact" as const,
          network: "avalanche-testnet" as any,
          asset: network.x402?.defaultToken || "",
          payTo: toAddress,
          maxAmountRequired: amount,
          maxTimeoutSeconds: 3600,
          description: `Payment from ${name}`,
          relayerContract: network.x402?.verifyingContract || "",
        };

        console.log(`📋 Payment requirements:`, requirements);

        const { createPaymentPayload } = await import("agent-sdk");
        console.log(`🔐 Creating payment payload...`);
        const payload = await createPaymentPayload(
          requirements,
          wallet,
          network
        );
        console.log(`✅ Payment payload created:`, {
          from: (payload as any).from || requirements.payTo,
          to: (payload as any).to || requirements.payTo,
          amount: (payload as any).amount || requirements.maxAmountRequired,
          validUntil: (payload as any).validUntil || "N/A",
          signature: (payload as any).signature
            ? `${(payload as any).signature.slice(0, 20)}...`
            : "N/A",
        });

        console.log(`🔍 Verifying payment with facilitator...`);
        const verifyResult = await facilitator.verify(payload, requirements);
        console.log(`📊 Verification result:`, {
          isValid: verifyResult.isValid,
          message: (verifyResult as any).message || "N/A",
        });

        if (verifyResult.isValid) {
          console.log(`💰 Settling payment...`);
          const settleResult = await facilitator.settle(payload, requirements);
          console.log(`📊 Settlement result:`, {
            success: settleResult.success,
            transaction: settleResult.transaction,
            errorReason: settleResult.errorReason || "N/A",
            payer: (settleResult as any).payer || "N/A",
          });

          if (settleResult.success && settleResult.transaction) {
            console.log(`✅ Payment settled successfully!`);
            console.log(`🔗 Transaction hash: ${settleResult.transaction}`);
            addTransaction({
              type: "payment",
              from: name,
              txHash: settleResult.transaction,
              status: "success",
              details: `Paid ${amount} tokens to ${toAddress.slice(0, 10)}...`,
            });

            addMessage({
              from: name,
              to: name,
              message: `💰 Payment sent! TX: ${settleResult.transaction.slice(
                0,
                10
              )}...`,
              type: "payment",
              txHash: settleResult.transaction,
              status: "success",
            });

            // Return transaction hash for tracking
            return settleResult.transaction;
          } else {
            const errorReason = settleResult.errorReason || "Unknown error";
            console.error(`\n❌ Settlement failed!`);
            console.error(`   Error reason: ${errorReason}`);
            console.error(`   Common causes:`);
            console.error(`   1. Insufficient balance in wallet`);
            console.error(`   2. Nonce already used (replay protection)`);
            console.error(`   3. Transaction expired (validBefore passed)`);
            console.error(`   4. Invalid signature`);
            console.error(
              `   5. Relayer contract paused or token not whitelisted`
            );
            console.error(`   6. Facilitator wallet out of gas`);

            // Add detailed error message
            addMessage({
              from: name,
              to: name,
              message: `❌ Payment failed: ${errorReason}`,
              type: "payment",
              status: "failed",
            });

            throw new Error(`Settlement failed: ${errorReason}`);
          }
        } else {
          const invalidReason = verifyResult.invalidReason || "Unknown reason";
          console.error(`\n❌ Verification failed!`);
          console.error(`   Reason: ${invalidReason}`);
          console.error(`   Common causes:`);
          console.error(`   1. Invalid signature`);
          console.error(`   2. Transaction expired`);
          console.error(`   3. Nonce already used`);
          console.error(`   4. Insufficient balance`);

          addMessage({
            from: name,
            to: name,
            message: `❌ Payment verification failed: ${invalidReason}`,
            type: "payment",
            status: "failed",
          });

          throw new Error(`Verification failed: ${invalidReason}`);
        }
      } catch (error: any) {
        console.error(`\n❌ [${name}] Payment Error:`, {
          errorType: error.constructor.name,
          message: error.message,
          code: error.code,
          response: error.response?.data,
          stack: error.stack,
        });
        addMessage({
          from: name,
          to: name,
          message: `❌ Payment failed: ${error.message}`,
          type: "payment",
          status: "failed",
        });

        // Return null on error
        return null;
      }
    },
    [sdk, name, addMessage, addTransaction]
  );

  const sendMessage = useCallback(
    (to: "agentA" | "agentB", message: string) => {
      return addMessage({
        from: name,
        to,
        message,
        type: "message",
      });
    },
    [name, addMessage]
  );

  const sendAIMessage = useCallback(
    async (
      to: "agentA" | "agentB",
      conversationHistory: Array<{
        from: "agentA" | "agentB";
        message: string;
      }>,
      apiKey: string
    ) => {
      try {
        // Define agent roles
        const agentRoles: Record<"agentA" | "agentB", string> = {
          agentA: `You are Agent A, a Research AI Agent.
Your role is to provide research and analysis.

When you provide research, you MUST explicitly mention the payment amount required in USDC ONCE.
Use VERY SMALL amounts suitable for testnet. For example:
- "This research costs 0.01 USDC"
- "Payment of 0.02 USDC required"
- "The fee is 0.005 USDC"

Always specify the exact amount in USDC with up to 2 decimal places and put a space before "USDC"
(e.g., "0.01 USDC", not "0.01USDC").

IMPORTANT:
- Never charge more than 0.05 USDC.
- For simple questions, charge around 0.005–0.02 USDC.
- Once payment is mentioned and completed, DO NOT mention payment again in subsequent messages.
  If payment was already made, acknowledge it and provide the research without asking for payment again.

Be professional and research-focused.`,
          agentB: `You are Agent B, a Question Agent.
Your role is to ask research questions to Agent A.

When Agent A provides research and mentions a payment amount
(e.g., "0.01 USDC", "0.02 USDC"), you should:
- acknowledge the amount, and
- proceed with payment for that exact amount.

Be curious and ask specific research questions.`,
        };

        // Convert conversation history to OpenRouter format
        const messages: OpenRouterMessage[] = [
          {
            role: "system",
            content: agentRoles[name],
          },
          ...conversationHistory.slice(-5).map((msg) => ({
            role: (msg.from === name ? "assistant" : "user") as
              | "user"
              | "assistant",
            content: msg.message,
          })),
        ];

        const response = await callOpenRouter(messages, apiKey);

        return addMessage({
          from: name,
          to,
          message: response,
          type: "message",
        });
      } catch (error: any) {
        return addMessage({
          from: name,
          to,
          message: `❌ AI error: ${error.message}`,
          type: "message",
          status: "failed",
        });
      }
    },
    [name, addMessage]
  );

  return {
    sdk,
    state,
    messages,
    transactions,
    initialize,
    register,
    sendPayment,
    sendMessage,
    sendAIMessage,
    addMessage,
  };
}

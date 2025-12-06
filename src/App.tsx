import { useState, useEffect } from "react";
import { useAgent } from "./hooks/useAgent";
import "./App.css";

function App() {
  // Agent private keys (in production, these would be securely managed)
  const [agentAPrivateKey] = useState(
    import.meta.env.VITE_AGENT_A_PRIVATE_KEY || ""
  );
  const [agentBPrivateKey] = useState(
    import.meta.env.VITE_AGENT_B_PRIVATE_KEY || ""
  );
  const [openRouterKey] = useState(
    import.meta.env.VITE_OPENROUTER_API_KEY || ""
  );

  const agentA = useAgent("agentA", agentAPrivateKey);
  const agentB = useAgent("agentB", agentBPrivateKey);

  const [isRunning, setIsRunning] = useState(false);

  useEffect(() => {
    console.log(
      "Agent A key:",
      agentAPrivateKey ? `${agentAPrivateKey.slice(0, 10)}...` : "NOT SET"
    );
    console.log(
      "Agent B key:",
      agentBPrivateKey ? `${agentBPrivateKey.slice(0, 10)}...` : "NOT SET"
    );

    if (agentAPrivateKey && agentBPrivateKey) {
      agentA.initialize();
      agentB.initialize();
    } else {
      console.warn("Private keys not set. Check .env file.");
    }
  }, [agentAPrivateKey, agentBPrivateKey]);

  // Helper function to extract payment amount from message or conversation history
  const extractPaymentAmount = (
    message: string,
    conversationHistory: Array<{ from: "agentA" | "agentB"; message: string }>
  ): number | null => {
    // First try current message
    let amount = extractAmountFromText(message);
    if (amount) {
      console.log(
        `💰 Extracted payment amount: ${amount} USDC from current message`
      );
      return amount;
    }

    // If not found, search conversation history (last 10 messages, most recent first)
    console.log(
      "🔍 Amount not found in current message, searching conversation history..."
    );
    const recentMessages = conversationHistory.slice(-10).reverse(); // Most recent first
    for (const msg of recentMessages) {
      amount = extractAmountFromText(msg.message);
      if (amount) {
        console.log(
          `💰 Extracted payment amount: ${amount} USDC from conversation history (${msg.from})`
        );
        return amount;
      }
    }

    console.log("⚠️ Could not extract payment amount from message or history");
    return null;
  };

  // Helper to extract amount from a single text
  const extractAmountFromText = (text: string): number | null => {
    const lowerText = text.toLowerCase();

    // Try to find number patterns like "5 USDC", "5.5 USDC", "$5", "5 dollars", etc.
    const patterns = [
      /(\d+\.?\d*)\s*usdt/i, // "5 USDC", "5.5 USDC"
      /usdt[:\s]+(\d+\.?\d*)/i, // "USDC: 5", "USDC 5"
      /\$(\d+\.?\d*)/i, // "$5", "$5.5"
      /(\d+\.?\d*)\s*dollars?/i, // "5 dollars", "5.5 dollar"
      /payment[:\s]+of\s+(\d+\.?\d*)/i, // "Payment of 5"
      /payment[:\s]+(\d+\.?\d*)/i, // "Payment: 5", "Payment 5"
      /cost[:\s]+(\d+\.?\d*)/i, // "Cost: 5", "Cost 5", "costs 5"
      /price[:\s]+(\d+\.?\d*)/i, // "Price: 5", "Price 5"
      /fee[:\s]+(\d+\.?\d*)/i, // "Fee: 5", "Fee 5"
      /charge[:\s]+(\d+\.?\d*)/i, // "Charge: 5", "Charge 5"
      /(\d+\.?\d*)\s+for/i, // "5 for", "5.5 for"
      /will\s+cost\s+(\d+\.?\d*)/i, // "will cost 5"
      /research\s+will\s+cost\s+(\d+\.?\d*)/i, // "research will cost 5"
    ];

    for (const pattern of patterns) {
      const match = lowerText.match(pattern);
      if (match && match[1]) {
        const amount = parseFloat(match[1]);
        if (!isNaN(amount) && amount > 0) {
          return amount;
        }
      }
    }

    // Try word numbers (one, two, three, etc.)
    const wordNumbers: Record<string, number> = {
      one: 1,
      two: 2,
      three: 3,
      four: 4,
      five: 5,
      six: 6,
      seven: 7,
      eight: 8,
      nine: 9,
      ten: 10,
    };

    for (const [word, num] of Object.entries(wordNumbers)) {
      if (
        lowerText.includes(`${word} usdt`) ||
        lowerText.includes(`usdt ${word}`)
      ) {
        return num;
      }
    }

    return null;
  };

  const startConversation = async () => {
    console.log("🚀 ========== Starting Agent Conversation ==========");
    console.log("📋 Pre-flight checks...");

    if (!agentA.state.registered) {
      console.log("📝 Agent A not registered, registering now...");
      await agentA.register();
    } else {
      console.log("✅ Agent A already registered:", agentA.state.id);
    }

    if (!agentB.state.registered) {
      console.log("📝 Agent B not registered, registering now...");
      await agentB.register();
    } else {
      console.log("✅ Agent B already registered:", agentB.state.id);
    }

    if (!openRouterKey) {
      console.error("❌ OpenRouter API key not set!");
      alert("Please set VITE_OPENROUTER_API_KEY in .env file");
      return;
    }

    console.log("✅ All checks passed, starting conversation...");
    setIsRunning(true);

    // Track conversation history
    const conversationHistory: Array<{
      from: "agentA" | "agentB";
      message: string;
    }> = [];
    let paymentCompleted = false;
    let maxIterations = 20; // Safety limit
    let iteration = 0;

    // Payment tracking to prevent duplicates
    const paymentTracker = {
      successfulPayments: new Set<string>(), // Track by "amount-recipient" key
      lastPaymentTime: 0,
      paymentCooldown: 30000, // 30 seconds cooldown between payments
      lastPaymentAmount: "",
      lastPaymentRecipient: "",
    };

    // Helper to create payment key
    const getPaymentKey = (amount: string, recipient: string) =>
      `${amount}-${recipient}`;

    // Helper to check if payment already made
    const hasPaymentBeenMade = (amount: string, recipient: string): boolean => {
      const key = getPaymentKey(amount, recipient);
      return paymentTracker.successfulPayments.has(key);
    };

    // Helper to mark payment as successful
    const markPaymentSuccessful = (
      amount: string,
      recipient: string,
      txHash: string
    ) => {
      const key = getPaymentKey(amount, recipient);
      paymentTracker.successfulPayments.add(key);
      paymentTracker.lastPaymentTime = Date.now();
      paymentTracker.lastPaymentAmount = amount;
      paymentTracker.lastPaymentRecipient = recipient;
      console.log(`✅ Payment tracked: ${key} (TX: ${txHash})`);
    };

    // Helper to check cooldown
    const isInCooldown = (): boolean => {
      const timeSinceLastPayment = Date.now() - paymentTracker.lastPaymentTime;
      return timeSinceLastPayment < paymentTracker.paymentCooldown;
    };

    console.log("💬 ========== Conversation Started ==========");

    // Agent B starts the conversation
    console.log("🤖 Agent B: Initiating conversation...");
    let lastMessage = await agentB.sendAIMessage("agentA", [], openRouterKey);
    console.log("💬 [Agent B → Agent A]:", lastMessage.message);
    console.log("📅 Timestamp:", lastMessage.timestamp.toISOString());
    conversationHistory.push({ from: "agentB", message: lastMessage.message });
    await new Promise((resolve) => setTimeout(resolve, 2000));

    // Continue conversation until payment is completed
    while (!paymentCompleted && iteration < maxIterations) {
      iteration++;
      console.log(
        `\n🔄 ========== Conversation Iteration ${iteration}/${maxIterations} ==========`
      );

      // Get current conversation history for context
      const recentHistory = conversationHistory.slice(-6); // Last 6 messages for context
      console.log(
        "📚 Conversation context (last 6 messages):",
        recentHistory.length,
        "messages"
      );

      // Agent A responds
      console.log("🤖 Agent A: Generating response...");
      const agentAMessage = await agentA.sendAIMessage(
        "agentB",
        recentHistory,
        openRouterKey
      );
      console.log("💬 [Agent A → Agent B]:", agentAMessage.message);
      console.log("📅 Timestamp:", agentAMessage.timestamp.toISOString());
      conversationHistory.push({
        from: "agentA",
        message: agentAMessage.message,
      });
      await new Promise((resolve) => setTimeout(resolve, 2000));

      // Check if payment mentioned in current message OR recent conversation history
      const paymentKeywords = [
        "pay",
        "payment",
        "price",
        "cost",
        "usdt",
        "fee",
        "charge",
      ];

      // Skip payment if message is an acknowledgment (e.g., "thank you for payment")
      const acknowledgmentPatterns = [
        /thank\s+you\s+for\s+(?:your\s+)?payment/i,
        /payment\s+(?:was\s+)?(?:already\s+)?(?:completed|received|sent|made)/i,
        /already\s+(?:paid|sent|completed)/i,
        /payment\s+received/i,
      ];

      const isAcknowledgment = acknowledgmentPatterns.some((pattern) =>
        pattern.test(agentAMessage.message)
      );

      if (isAcknowledgment) {
        console.log(
          "✅ Payment acknowledgment detected, skipping payment trigger"
        );
        // Continue conversation without payment
        await new Promise((resolve) => setTimeout(resolve, 2000));
        continue;
      }

      // Check current message
      const currentMessageHasPayment = paymentKeywords.some((keyword) =>
        agentAMessage.message.toLowerCase().includes(keyword)
      );

      // Check recent conversation history (last 5 messages) for payment mentions
      const recentHistoryHasPayment = conversationHistory
        .slice(-5)
        .some((msg) =>
          paymentKeywords.some((keyword) =>
            msg.message.toLowerCase().includes(keyword)
          )
        );

      const requiresPayment =
        currentMessageHasPayment || recentHistoryHasPayment;

      console.log(
        "🔍 Payment detection:",
        requiresPayment ? "✅ Payment required" : "❌ No payment mentioned"
      );
      if (requiresPayment) {
        if (currentMessageHasPayment) {
          console.log("💰 Payment keywords found in current message");
        } else if (recentHistoryHasPayment) {
          console.log("💰 Payment keywords found in conversation history");
        }
      }

      if (requiresPayment && agentA.state.address && !paymentCompleted) {
        console.log("\n💳 ========== Payment Flow Initiated ==========");

        // Extract payment amount from current message OR conversation history
        const extractedAmount = extractPaymentAmount(
          agentAMessage.message,
          conversationHistory
        );
        if (!extractedAmount) {
          console.log(
            "⚠️ Could not extract payment amount, skipping payment to prevent wrong amount"
          );
          // Continue conversation without payment
          await new Promise((resolve) => setTimeout(resolve, 2000));
          continue;
        }

        const paymentAmountUSDC = extractedAmount;
        const paymentAmountWei = (paymentAmountUSDC * 1e6).toString(); // USDC has 6 decimals

        console.log("📤 Agent B: Checking payment eligibility...");
        console.log("📍 Recipient address:", agentA.state.address);
        console.log(
          `💵 Amount: ${paymentAmountUSDC} USDC (${paymentAmountWei} wei)`
        );
        console.log(`📝 Original message: "${agentAMessage.message}"`);

        // Check if payment already made for this amount/recipient
        if (hasPaymentBeenMade(paymentAmountWei, agentA.state.address)) {
          console.log("⚠️ Payment already made for this amount and recipient!");
          console.log(`   Amount: ${paymentAmountUSDC} USDC`);
          console.log(`   Recipient: ${agentA.state.address}`);
          console.log("   Skipping duplicate payment...");

          agentB.addMessage({
            from: "agentB",
            to: "agentA",
            message: `✅ Payment of ${paymentAmountUSDC} USDC was already completed. No need to pay again.`,
            type: "message",
          });

          // Continue conversation without payment
          await new Promise((resolve) => setTimeout(resolve, 2000));
          continue;
        }

        // Check cooldown period
        if (isInCooldown()) {
          const remainingCooldown = Math.ceil(
            (paymentTracker.paymentCooldown -
              (Date.now() - paymentTracker.lastPaymentTime)) /
              1000
          );
          console.log(
            `⏳ Payment cooldown active. Wait ${remainingCooldown} seconds before next payment.`
          );

          agentB.addMessage({
            from: "agentB",
            to: "agentA",
            message: `⏳ Please wait ${remainingCooldown} seconds before requesting another payment.`,
            type: "message",
          });

          await new Promise((resolve) => setTimeout(resolve, 2000));
          continue;
        }

        // Agent B acknowledges and initiates payment
        agentB.addMessage({
          from: "agentB",
          to: "agentA",
          message: `💰 Initiating payment of ${paymentAmountUSDC} USDC for the research...`,
          type: "payment",
          status: "pending",
        });
        console.log("💬 [Agent B → Agent A]: Payment initiation message added");

        try {
          // Attempt payment with extracted amount
          console.log(
            `🔄 Calling sendPayment with ${paymentAmountUSDC} USDC...`
          );

          // Call sendPayment and capture transaction hash
          const paymentTxHash = await agentB.sendPayment(
            agentA.state.address,
            paymentAmountWei
          );
          console.log("✅ sendPayment call completed");

          // Wait a bit for transaction to be recorded in state
          await new Promise((resolve) => setTimeout(resolve, 2000));

          // Verify payment was successful by checking transaction hash
          if (paymentTxHash) {
            markPaymentSuccessful(
              paymentAmountWei,
              agentA.state.address,
              paymentTxHash
            );
            console.log("✅ Payment transaction confirmed!");
            console.log(`📝 Transaction hash: ${paymentTxHash}`);
            paymentCompleted = true;

            console.log(
              "\n🎉 ========== Payment Completed Successfully =========="
            );
            // Agent B confirms successful payment
            console.log("💬 Agent B: Confirming payment...");
            const confirmMsg = await agentB.sendAIMessage(
              "agentA",
              [
                ...conversationHistory,
                { from: "agentA", message: agentAMessage.message },
              ],
              openRouterKey
            );
            console.log("💬 [Agent B → Agent A]:", confirmMsg.message);
            conversationHistory.push({
              from: "agentB",
              message: confirmMsg.message,
            });

            // Agent A acknowledges receipt
            await new Promise((resolve) => setTimeout(resolve, 2000));
            console.log("💬 Agent A: Acknowledging receipt...");
            const ackMsg = await agentA.sendAIMessage(
              "agentB",
              conversationHistory,
              openRouterKey
            );
            console.log("💬 [Agent A → Agent B]:", ackMsg.message);
            conversationHistory.push({
              from: "agentA",
              message: ackMsg.message,
            });

            console.log("✅ Conversation completed successfully!");
            break; // Exit loop - payment completed
          } else {
            console.warn(
              "⚠️ Payment transaction hash not found - payment may have failed"
            );
          }
        } catch (error: any) {
          console.error("\n❌ ========== Payment Error ==========");
          console.error("Error type:", error.constructor.name);
          console.error("Error message:", error.message);
          console.error("Error stack:", error.stack);
          if (error.response) {
            console.error(
              "HTTP Response:",
              error.response.status,
              error.response.data
            );
          }
          if (error.transaction) {
            console.error("Transaction hash:", error.transaction.hash);
          }

          // Agent B reports payment failure
          console.log("💬 Agent B: Reporting payment failure...");
          const errorMsg = await agentB.sendAIMessage(
            "agentA",
            [
              ...conversationHistory,
              { from: "agentA", message: agentAMessage.message },
            ],
            openRouterKey
          );
          console.log("💬 [Agent B → Agent A]:", errorMsg.message);
          conversationHistory.push({
            from: "agentB",
            message: errorMsg.message,
          });

          // Continue conversation - maybe retry payment
          await new Promise((resolve) => setTimeout(resolve, 2000));
        }
      } else {
        // Agent B continues the conversation
        console.log("💬 Agent B: Continuing conversation...");
        const agentBMessage = await agentB.sendAIMessage(
          "agentA",
          conversationHistory,
          openRouterKey
        );
        console.log("💬 [Agent B → Agent A]:", agentBMessage.message);
        console.log("📅 Timestamp:", agentBMessage.timestamp.toISOString());
        conversationHistory.push({
          from: "agentB",
          message: agentBMessage.message,
        });

        // Check if Agent B explicitly says they will pay (e.g., "I will proceed with payment of 5 USDC")
        const agentBWillPayPatterns = [
          /will\s+(?:proceed\s+with\s+)?(?:the\s+)?payment/i,
          /proceeding\s+with\s+payment/i,
          /sending\s+payment/i,
          /initiating\s+payment/i,
          /making\s+payment/i,
        ];

        const agentBWillPay = agentBWillPayPatterns.some((pattern) =>
          pattern.test(agentBMessage.message)
        );

        if (agentBWillPay && agentA.state.address && !paymentCompleted) {
          console.log(
            "💳 Agent B explicitly mentioned they will pay, extracting amount..."
          );

          // Extract payment amount from Agent B's message or conversation history
          const extractedAmount = extractPaymentAmount(
            agentBMessage.message,
            conversationHistory
          );
          if (extractedAmount) {
            const paymentAmountUSDC = extractedAmount;
            const paymentAmountWei = (paymentAmountUSDC * 1e6).toString();

            // Check if payment already made
            if (hasPaymentBeenMade(paymentAmountWei, agentA.state.address)) {
              console.log("⚠️ Payment already made, skipping...");
            } else if (!isInCooldown()) {
              console.log(`💰 Agent B will pay ${paymentAmountUSDC} USDC`);

              try {
                const paymentTxHash = await agentB.sendPayment(
                  agentA.state.address,
                  paymentAmountWei
                );

                if (paymentTxHash) {
                  markPaymentSuccessful(
                    paymentAmountWei,
                    agentA.state.address,
                    paymentTxHash
                  );
                  paymentCompleted = true;

                  console.log(
                    "\n🎉 ========== Payment Completed Successfully =========="
                  );
                  console.log(`✅ Payment transaction: ${paymentTxHash}`);

                  // Break out of loop
                  break;
                }
              } catch (error: any) {
                console.error("Payment failed:", error.message);
              }
            } else {
              const remainingCooldown = Math.ceil(
                (paymentTracker.paymentCooldown -
                  (Date.now() - paymentTracker.lastPaymentTime)) /
                  1000
              );
              console.log(
                `⏳ Payment cooldown active. Wait ${remainingCooldown} seconds.`
              );
            }
          } else {
            console.log(
              "⚠️ Could not extract payment amount from Agent B message"
            );
          }
        }

        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }

    console.log("\n🏁 ========== Conversation Ended ==========");
    if (paymentCompleted) {
      console.log("✅ Status: Payment completed successfully!");
      console.log("📊 Total iterations:", iteration);
      console.log("💬 Total messages:", conversationHistory.length);
    } else if (iteration >= maxIterations) {
      console.warn(
        "⚠️ Status: Reached maximum iterations without completing payment"
      );
      console.log("📊 Total iterations:", iteration);
      console.log("💬 Total messages:", conversationHistory.length);
    }
    console.log("📋 Final conversation history:", conversationHistory);

    setIsRunning(false);
  };

  return (
    <div className="app">
      <header className="header">
        <h1>🤖 AI Agents Demo - ERC-8004 + x402</h1>
        <p>
          Two autonomous agents communicating and making onchain transactions
        </p>
        <p className="network-badge">🌐 Avalanche Fuji Testnet</p>
      </header>

      {(!agentAPrivateKey || !agentBPrivateKey || !openRouterKey) && (
        <div className="warning">
          <p>
            ⚠️ Please set VITE_AGENT_A_PRIVATE_KEY, VITE_AGENT_B_PRIVATE_KEY,
            and VITE_OPENROUTER_API_KEY in .env file
          </p>
        </div>
      )}

      <div className="agents-container">
        <div className="agent-panel">
          <h2>🔬 Agent A - Research AI</h2>
          <div className="agent-info">
            <p>
              <strong>Role:</strong> Research Agent (Sells research for USDC)
            </p>
            <p>
              <strong>Address:</strong>{" "}
              {agentA.state.address || "Not initialized"}
            </p>
            <p>
              <strong>Registered:</strong>{" "}
              {agentA.state.registered ? "✅ Yes" : "❌ No"}
            </p>
            {agentA.state.id && (
              <p>
                <strong>Agent ID:</strong> {agentA.state.id}
              </p>
            )}
            {agentA.state.domain && (
              <p>
                <strong>Domain:</strong> {agentA.state.domain}
              </p>
            )}
          </div>
        </div>

        <div className="agent-panel">
          <h2>❓ Agent B - Question Agent</h2>
          <div className="agent-info">
            <p>
              <strong>Role:</strong> Question Agent (Asks questions, pays for
              research)
            </p>
            <p>
              <strong>Address:</strong>{" "}
              {agentB.state.address || "Not initialized"}
            </p>
            <p>
              <strong>Registered:</strong>{" "}
              {agentB.state.registered ? "✅ Yes" : "❌ No"}
            </p>
            {agentB.state.id && (
              <p>
                <strong>Agent ID:</strong> {agentB.state.id}
              </p>
            )}
            {agentB.state.domain && (
              <p>
                <strong>Domain:</strong> {agentB.state.domain}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="controls">
        <button
          onClick={startConversation}
          disabled={isRunning || !agentAPrivateKey || !agentBPrivateKey}
          className="primary-button"
        >
          {isRunning ? "🔄 Running..." : "🚀 Start Agent Conversation"}
        </button>
        <button
          onClick={() => agentA.register()}
          disabled={agentA.state.registered}
          className="secondary-button"
        >
          Register Agent A
        </button>
        <button
          onClick={() => agentB.register()}
          disabled={agentB.state.registered}
          className="secondary-button"
        >
          Register Agent B
        </button>
      </div>

      <div className="conversation-panel">
        <h2>💬 Agent Conversation</h2>
        <div className="messages">
          {[...agentA.messages, ...agentB.messages]
            .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime())
            .map((msg, idx) => (
              <div key={msg.id || idx} className={`message ${msg.from}`}>
                <span className="agent-label">
                  {msg.from === "agentA"
                    ? "🔬 Research Agent"
                    : "❓ Question Agent"}
                </span>
                <span className="message-text">{msg.message}</span>
                {msg.txHash && (
                  <span className="tx-hash">
                    💸 Payment TX: {msg.txHash.slice(0, 10)}...
                  </span>
                )}
                {msg.type === "payment" && msg.status === "success" && (
                  <span className="payment-badge">✅ Payment Successful</span>
                )}
                {msg.type === "payment" && msg.status === "pending" && (
                  <span className="payment-badge">
                    ⏳ Processing Payment...
                  </span>
                )}
                <span className="timestamp">
                  {msg.timestamp.toLocaleTimeString()}
                </span>
              </div>
            ))}
        </div>
      </div>

      <div className="transactions-panel">
        <h2>📊 Transaction Log</h2>
        <div className="transactions">
          {[...agentA.transactions, ...agentB.transactions]
            .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime())
            .map((tx) => (
              <div key={tx.id} className={`transaction ${tx.status}`}>
                <div className="tx-header">
                  <span className="tx-type">{tx.type.toUpperCase()}</span>
                  <span className="tx-agent">{tx.from}</span>
                  <span className={`tx-status ${tx.status}`}>{tx.status}</span>
                </div>
                <div className="tx-details">{tx.details}</div>
                <div className="tx-hash">TX: {tx.txHash.slice(0, 20)}...</div>
                <a
                  href={`https://testnet.snowscan.xyz/tx/${tx.txHash}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tx-link"
                >
                  View on Snowscan →
                </a>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}

export default App;

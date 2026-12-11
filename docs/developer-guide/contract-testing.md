# Contract Testing

This guide covers comprehensive testing strategies for smart contracts integrated with WalletAgent using prompts for AI agents.

## Overview

Contract testing with WalletAgent provides:
- **Isolated Test Environments**: Clean state for each test
- **Multi-Chain Testing**: Test across different blockchain networks
- **Prompts for Testing**: Direct prompts to AI agents for test execution
- **Comprehensive Validation**: Transaction receipts, gas estimation, and simulation
- **Real Blockchain Testing**: Integration with Anvil for realistic conditions

## Test Environment Setup

### Test Container Configuration

**Developer Prompt:**
> "Set up an isolated test environment for contract testing. Create a fresh testing environment that automatically cleans up between tests and provides a clean state for each test case."

**AI Agent Response:**
The AI will create isolated testing environments and ensure proper cleanup between test runs.

### Anvil Integration

**Developer Prompt:**
> "Start a local Anvil blockchain for testing and configure the environment to run integration tests against real blockchain conditions."

**Setup Commands:**
```bash
# Start Anvil in separate terminal
anvil

# Run tests with real blockchain
USE_REAL_ANVIL=true bun test test/integration/contract-e2e.test.ts
```

### Test Configuration

**Developer Prompt:**
> "Configure the test environment to use Anvil chain (chainId 31337) with automatic wallet connection for streamlined testing."

## Contract Deployment Testing

### Deployment Verification

**Developer Prompt:**
> "Load the contract configuration from './src/generated.ts' and verify that the Counter contract is properly deployed. Check that it has a valid address and is accessible."

**Test Scenario:**
> "Verify the Counter contract has the correct initial state by reading the 'number' function and confirming it returns 0."

**Expected AI Response:**
The AI will load the Wagmi config, list available contracts, find the Counter contract, validate its address format (0x followed by 40 hex characters), and verify the initial state.

### Multi-Chain Deployment

**Developer Prompt:**
> "Test that contracts are properly deployed across multiple chains. Verify that the Counter contract exists on both Anvil (chain 31337) and Sepolia (chain 11155111) with different addresses."

**Test Scenario:**
> "Load the contract configuration and confirm that the same contract name exists on multiple chains but with different deployment addresses, proving independent deployments."

## Read Function Testing

### Basic Read Operations

**Developer Prompt:**
> "Test reading simple values from the Counter contract. Read the 'number' function and verify it returns a bigint value that's greater than or equal to 0."

**Developer Prompt:**
> "Test reading functions that require parameters. Call the 'balanceOf' function on the ERC20Token contract with address '0x742d35Cc6634C0532925a3b8D7389C4e0C5F0532' and verify it returns a bigint balance."

**Developer Prompt:**
> "Test reading view functions that return complex data types. Call the 'name' function on the ERC20Token contract and verify it returns a non-empty string."

### Error Handling in Reads

**Error Testing Scenario:**
> "Test error handling by attempting to call a non-existent function called 'nonExistentFunction' on the Counter contract. Verify that this throws an appropriate error."

**Error Testing Scenario:**
> "Test parameter validation by calling the 'balanceOf' function with an invalid address format like 'invalid-address'. Confirm this results in a validation error."

**Expected Behavior:**
The AI will set up test environments, execute the read operations, validate return types and values, and properly handle error cases with appropriate exception throwing.

## Write Function Testing

### Transaction Execution

**Developer Prompt:**
> "Test state-changing contract functions. First, read the initial value from the Counter contract's 'number' function, then call the 'increment' function, wait for transaction confirmation, and verify the value increased by 1."

**Expected Flow:**
1. AI reads initial counter value
2. Executes increment transaction and returns transaction hash (64-character hex string starting with 0x)
3. Waits for transaction receipt confirmation
4. Verifies the new counter value is exactly 1 more than the initial value

**Developer Prompt:**
> "Test functions that accept parameters. Call the Counter contract's 'setNumber' function with the value 42, wait for confirmation, then read back the number to verify it was set correctly."

**Test Scenario:**
> "Execute a parameterized write function and verify the state change by reading the updated value from the contract."

### Payable Functions

**Developer Prompt:**
> "Test payable functions that accept ETH transfers. Call the PayableContract's 'deposit' function and send 0.1 ETH with the transaction. Verify the transaction succeeds and the correct ETH amount was transferred."

**Expected Verification:**
The AI will execute the payable function, confirm the transaction receipt shows success status, and verify the transaction value equals 100000000000000000 wei (0.1 ETH).

## Gas Testing

### Gas Estimation

**Developer Prompt:**
> "Estimate the gas required for calling the Counter contract's increment function. Provide the contract address and function data, then verify the gas estimate is a positive bigint value."

**Gas Estimation Scenario:**
> "Estimate gas for a transaction to address '0x5FbDB2315678afecb367f032d93F642f64180aa3' with function data '0xd09de08a' (increment function selector) and confirm the estimate is greater than 0."

**Accuracy Testing Prompt:**
> "Compare gas estimates with actual gas usage. First estimate gas for the Counter increment function, then execute the actual transaction and verify the estimate is higher than actual usage (includes safety buffer) but not more than double the actual usage."

**Expected Results:**
The AI will provide gas estimates as bigint values, execute transact…62152 tokens truncated…

  describe("get_wallet_info", () => {
    it("should show mock wallet info by default", async () => {
      await expectToolSuccess("set_wallet_type", { type: "mock" })

      const result = await expectToolSuccess("get_wallet_info", {})

      expect(result.text).toContain("Type: mock")
      expect(result.text).toContain("Available addresses:")
    })

    it("should show private key wallet info when set", async () => {
      // Import key and set type
      await expectToolSuccess("import_private_key", {
        privateKey: TEST_PRIVATE_KEY,
      })
      await expectToolSuccess("set_wallet_type", { type: "privateKey" })

      const result = await expectToolSuccess("get_wallet_info", {})

      expect(result.text).toContain("Type: privateKey")
      expect(result.text).toContain(TEST_ADDRESS_1)
    })
  })

  describe("private key wallet operations", () => {
    it("should be able to connect with private key wallet", async () => {
      // Import key and set type
      await expectToolSuccess("import_private_key", {
        privateKey: TEST_PRIVATE_KEY,
      })
      await expectToolSuccess("set_wallet_type", { type: "privateKey" })

      // Connect to the private key wallet
      const result = await expectToolSuccess("connect_wallet", {
        address: TEST_ADDRESS_1,
      })

      expect(result.text).toContain("Connected to wallet")
    })

    it("should be able to sign messages with private key", async () => {
      // Import, set type, and connect
      await expectToolSuccess("import_private_key", {
        privateKey: TEST_PRIVATE_KEY,
      })
      await expectToolSuccess("set_wallet_type", { type: "privateKey" })
      await expectToolSuccess("connect_wallet", {
        address: TEST_ADDRESS_1,
      })

      // Sign a message
      const result = await expectToolSuccess("sign_message", {
        message: "Hello, world!",
      })

      expect(result.text).toContain("Message signed successfully")
      expect(result.text).toContain("0x") // Should contain signature
    })
  })
})

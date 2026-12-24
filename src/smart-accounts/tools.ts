import { ErrorCode, McpError, type Tool } from "@modelcontextprotocol/sdk/types.js"
import { type Address, getAddress, type Hex, isAddress } from "viem"
import { z } from "zod"
import { algorithm, proofBytes, snapshot, verifyAccount, verifyLean } from "./verification.js"

export const address = z
  .string()
  .refine((value) => isAddress(value))
  .transform((value): Address => getAddress(value))
export const bytes = (length: number) =>
  z
    .string()
    .regex(new RegExp(`^0x[0-9a-fA-F]{${length * 2}}$`))
    .transform((value): Hex => value as Hex)
const chainId = z.number().int().positive().safe()

export function defineTool<T extends z.ZodRawShape>(
  name: string,
  description: string,
  shape: T,
  run: (args: z.output<z.ZodObject<T>>) => Promise<unknown>,
) {
  const schema = z.strictObject(shape)
  const definition: Tool = {
    name,
    description,
    inputSchema: z.toJSONSchema(schema, { io: "input", target: "draft-7" }) as Tool["inputSchema"],
  }
  return {
    definition,
    async execute(args: unknown) {
      const parsed = schema.safeParse(args)
      if (!parsed.success) throw new McpError(ErrorCode.InvalidParams, `Invalid fields for ${name}`)
      try {
        const result = await run(parsed.data)
        const text = JSON.stringify(result, (_, item) =>
          typeof item === "bigint" ? item.toString() : item,
        )
        return { content: [{ type: "text" as const, text }] }
      } catch (error) {
        if (error instanceof McpError) throw error
        // RPC errors can contain provider credentials and the entire proof.
        throw new McpError(ErrorCode.InternalError, "Could not verify RPC, chain or contract state")
      }
    },
  }
}
export type WalletTool = ReturnType<typeof defineTool>
export const smartAccountTools = [
  defineTool(
    "verify_contract_signature",
    "Read ERC-1271 for a business digest. The account defines its own signature policy.",
    {
      chainId,
      account: address,
      hash: bytes(32),
      signature: z
        .string()
        .regex(/^0x(?:[a-fA-F0-9]{2}){1,32768}$/)
        .transform((value) => value as Hex),
    },
    async ({ chainId, account, hash, signature }) => {
      const ctx = await snapshot(chainId)
      return {
        chainId,
        account,
        blockNumber: ctx.blockNumber,
        valid: await verifyAccount(ctx, account, hash, signature),
      }
    },
  ),
  defineTool(
    "verify_post_quantum_signature",
    "Check leanSPHINCS:160-v1 against a trusted verifier code hash. Use a 32-byte signing digest for ERC-7913 or the full 40-byte frame message. Does not check account authority.",
    {
      chainId,
      verifier: address,
      verifierCodeHash: bytes(32),
      publicKey: bytes(40),
      signature: bytes(proofBytes),
      kind: z.enum(["application", "frame"]),
      message: z.union([bytes(32), bytes(40)]),
    },
    async (input) => {
      if (
        input.message.length !== (input.kind === "application" ? 66 : 82) ||
        /^0x0{40}|0{40}$/.test(input.publicKey)
      ) {
        throw new McpError(
          ErrorCode.InvalidParams,
          "Invalid public key or message length for signing mode",
        )
      }
      const ctx = await snapshot(input.chainId)
      return {
        algorithm,
        chainId: ctx.chainId,
        blockNumber: ctx.blockNumber,
        verifier: input.verifier,
        kind: input.kind,
        valid: await verifyLean(ctx, input),
      }
    },
  ),
]

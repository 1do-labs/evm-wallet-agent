import { Erc7702ImplementationArgsSchema, Erc7702TransactionHashArgsSchema } from "../../schemas.js"
import {
  activateErc7702Account,
  getErc7702Status,
  prepareErc7702Authorization,
  signErc7702Authorization,
  waitForErc7702Transaction,
} from "../../erc7702/runtime.js"
import { BaseToolHandler } from "../handler-registry.js"

const jsonResponse = (value: unknown) => JSON.stringify(value, (_, item) => typeof item === "bigint" ? item.toString() : item, 2)

export class Erc7702StatusHandler extends BaseToolHandler {
  constructor() { super("erc7702_status", "Read the connected wallet's ERC-7702 delegation status") }
  async execute(args: unknown) {
    const { implementation } = this.validateArgs(Erc7702ImplementationArgsSchema.partial(), args)
    return this.createTextResponse(jsonResponse(await getErc7702Status(implementation)))
  }
}

export class Erc7702PrepareHandler extends BaseToolHandler {
  constructor() { super("erc7702_prepare_authorization", "Prepare an ERC-7702 authorization without signing or broadcasting") }
  async execute(args: unknown) {
    const input = this.validateArgs(Erc7702ImplementationArgsSchema, args)
    return this.createTextResponse(jsonResponse(await prepareErc7702Authorization(input.implementation, input.nonce)))
  }
}

export class Erc7702SignHandler extends BaseToolHandler {
  constructor() { super("erc7702_sign_authorization", "Sign an ERC-7702 authorization with the local wallet") }
  async execute(args: unknown) {
    const input = this.validateArgs(Erc7702ImplementationArgsSchema, args)
    return this.createTextResponse(jsonResponse(await signErc7702Authorization(input.implementation, input.nonce)))
  }
}

export class Erc7702ActivateHandler extends BaseToolHandler {
  constructor() { super("erc7702_activate", "Broadcast an ERC-7702 activation transaction") }
  async execute(args: unknown) {
    const { implementation } = this.validateArgs(Erc7702ImplementationArgsSchema, args)
    return this.createTextResponse(jsonResponse(await activateErc7702Account(implementation)))
  }
}

export class Erc7702WaitHandler extends BaseToolHandler {
  constructor() { super("erc7702_wait_transaction", "Wait for an ERC-7702 transaction receipt") }
  async execute(args: unknown) {
    const input = this.validateArgs(Erc7702TransactionHashArgsSchema, args)
    return this.createTextResponse(jsonResponse(await waitForErc7702Transaction(input.hash, input.confirmations ?? 1)))
  }
}

export const erc7702Handlers = [
  new Erc7702StatusHandler(),
  new Erc7702PrepareHandler(),
  new Erc7702SignHandler(),
  new Erc7702ActivateHandler(),
  new Erc7702WaitHandler(),
]

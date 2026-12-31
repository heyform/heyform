import { Logger as L } from '@nestjs/common'

// Forward only the arguments the caller passed. Nest's logger treats an explicit `undefined`
// context as an extra message and prints it as its own `undefined` line.
export class Logger extends L {
  static info(message: any, ...optionalParams: [context?: string]): void {
    L.log(message, ...optionalParams)
  }

  static trace(message: any, ...optionalParams: [trace?: string, context?: string]): void {
    L.error(message, ...optionalParams)
  }

  static fatal(message: any, ...optionalParams: [trace?: string, context?: string]): void {
    L.error(message, ...optionalParams)
  }

  info(message: any, ...optionalParams: [context?: string]): void {
    this.log(message, ...optionalParams)
  }

  trace(message: any, ...optionalParams: [trace?: string, context?: string]): void {
    this.error(message, ...optionalParams)
  }

  fatal(message: any, ...optionalParams: [trace?: string, context?: string]): void {
    this.error(message, ...optionalParams)
  }
}

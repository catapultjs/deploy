import { bin } from './task.ts'
import { Context } from './context.ts'
import { PackageManager } from './enums.ts'

function getManager(): PackageManager {
  return Context.get().config.packageManager ?? PackageManager.NPM
}

/** Returns the current package manager binary (npm, pnpm, yarn, bun). */
export function pm(): string {
  return bin(getManager())
}

export interface PmCommands {
  install: string
  installProd: string
  exec(command: string): string
}

/**
 * Commands of a package manager. `binary` defaults to the manager name; the helpers
 * below pass the server binary (`bin`), a container build passes nothing.
 */
export function pmCommands(manager: PackageManager, binary: string = manager): PmCommands {
  if (manager === PackageManager.PNPM || manager === PackageManager.YARN) {
    const prod = manager === PackageManager.PNPM ? '--prod' : '--production'
    return {
      install: `${binary} install --frozen-lockfile`,
      installProd: `${binary} install --frozen-lockfile ${prod}`,
      exec: (command) => `${binary} exec ${command}`,
    }
  }
  return {
    install: `${binary} ci`,
    installProd: `${binary} ci --omit=dev`,
    exec: (command) =>
      manager === PackageManager.BUN ? `${binary} x ${command}` : `${binary} exec -- ${command}`,
  }
}

/** Returns the install command with frozen lockfile. */
export function pmInstall(): string {
  return pmCommands(getManager(), pm()).install
}

/** Returns the production-only install command. */
export function pmInstallProd(): string {
  return pmCommands(getManager(), pm()).installProd
}

/** Runs a package binary using the current package manager. */
export function pmExec(command: string): string {
  return pmCommands(getManager(), pm()).exec(command)
}

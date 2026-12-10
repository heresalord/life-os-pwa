import { ConnectedAgents } from './ConnectedAgents'

/** Standalone page wrapper; coordinator may instead embed the section in SettingsPage. */
export function ConnectedAgentsPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-8">
      <ConnectedAgents />
    </main>
  )
}

export default ConnectedAgentsPage

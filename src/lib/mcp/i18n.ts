// Local en/fr strings for the MCP consent + Connected Agents UI.
// Kept here (instead of src/i18n/locales/*.json) so this slice does not
// modify shared files; the coordinator may fold these into the main
// locale files during integration. French must stay complete: every key
// exists in both locales.

import type { McpDomain } from './scopes'

export type McpLocale = 'en' | 'fr'

const en = {
  consentTitle: 'Connect an agent to Kairo',
  consentIntro: (client: string) =>
    `${client} is asking to access your Kairo data through MCP. Choose what it may do. You can change or revoke this anytime in Settings > Connected Agents.`,
  consentSignedInAs: (email: string) => `Signed in as ${email}`,
  consentRedirect: 'After approval you will be sent back to:',
  consentRequestedScopes: 'Requested sign-in scopes:',
  consentNever: 'Agents can never access PIN-locked notes, account security, recovery, friends, or messages, and cannot permanently delete anything.',
  presetReadOnly: 'Read-only',
  presetFull: 'Full access',
  presetCustom: 'Custom',
  read: 'Read',
  write: 'Write',
  approve: 'Approve access',
  deny: 'Deny',
  approving: 'Approving…',
  denying: 'Denying…',
  loading: 'Loading authorization request…',
  missingAuthorization: 'This page is only reached from an agent connection flow (missing authorization_id).',
  signInRequired: 'Sign in to Kairo first, then return to this page to approve the agent.',
  signIn: 'Sign in',
  loadError: 'Could not load this authorization request. It may have expired; restart the connection from your agent.',
  approveError: 'Approval failed. Nothing was granted; please try again.',
  denyError: 'Denying failed; please try again.',
  noScopesSelected: 'Select at least one permission, or deny the request.',
  agentsTitle: 'Connected Agents',
  agentsIntro: 'AI agents you approved to access Kairo through MCP. Revoking takes effect immediately.',
  agentsEmpty: 'No agents connected yet. Follow the steps below to connect your first agent.',
  connectTitle: 'Connect your AI assistant',
  connectIntro: 'Kairo works with Muse and any MCP-compatible AI client. Your assistant only ever sees your own data, with the permissions you approve here.',
  serverUrlLabel: 'Kairo MCP server URL',
  copy: 'Copy',
  copied: 'Copied',
  museTitle: 'In the Muse app',
  museSteps: [
    'Ask Muse to connect to Kairo, or add a custom connector with the server URL above.',
    'When Muse asks for a client ID, paste the Muse client ID below and leave the client secret empty.',
    'Sign in to Kairo and approve the permissions you want to grant.',
    'Ask Muse to check your Kairo account. It will appear in the list below.',
  ],
  museClientIdLabel: 'Muse client ID (no secret needed)',
  otherTitle: 'In another MCP client',
  otherSteps: [
    'Add a remote MCP server with the server URL above.',
    'The client registers itself automatically and opens Kairo sign-in.',
    'Approve the permissions you want to grant.',
  ],
  connectNote: 'Agents can never see PIN-locked notes, messages, friends, or account security settings, and cannot permanently delete anything. Revoke access here anytime.',
  agentsLoading: 'Loading connected agents…',
  agentsLoadError: 'Could not load connected agents.',
  grantedOn: (date: string) => `Connected ${date}`,
  lastUsed: (date: string) => `Last used ${date}`,
  revoked: 'Revoked',
  revoke: 'Revoke access',
  revoking: 'Revoking…',
  revokeConfirm: (client: string) => `Revoke ${client}? It will immediately lose access to Kairo.`,
  savePermissions: 'Save permissions',
  saving: 'Saving…',
  saved: 'Permissions saved.',
  saveError: 'Could not save permissions.',
  revokeError: 'Could not revoke access.',
  recentActivity: 'Recent agent activity',
  activityEmpty: 'No agent activity yet.',
  activityOk: 'ok',
  activityError: 'error',
  activityDenied: 'denied',
  activityReplayed: 'replayed',
  domains: {
    tasks: 'Tasks',
    inbox: 'Inbox',
    notes: 'Notes (PIN-locked excluded)',
    agenda: 'Agenda',
    goals: 'Goals & habits',
    daily: 'Daily log',
    finance: 'Finance',
    books: 'Books',
    projects: 'Projects',
  } satisfies Record<McpDomain, string>,
}

const fr: typeof en = {
  consentTitle: 'Connecter un agent à Kairo',
  consentIntro: (client: string) =>
    `${client} demande l’accès à vos données Kairo via MCP. Choisissez ce qu’il peut faire. Vous pourrez modifier ou révoquer cet accès à tout moment dans Réglages > Agents connectés.`,
  consentSignedInAs: (email: string) => `Connecté en tant que ${email}`,
  consentRedirect: 'Après approbation, vous serez redirigé vers :',
  consentRequestedScopes: 'Portées de connexion demandées :',
  consentNever: 'Les agents ne peuvent jamais accéder aux notes verrouillées par code PIN, à la sécurité du compte, à la récupération, aux amis ou aux messages, et ne peuvent rien supprimer définitivement.',
  presetReadOnly: 'Lecture seule',
  presetFull: 'Accès complet',
  presetCustom: 'Personnalisé',
  read: 'Lire',
  write: 'Écrire',
  approve: 'Approuver l’accès',
  deny: 'Refuser',
  approving: 'Approbation…',
  denying: 'Refus…',
  loading: 'Chargement de la demande d’autorisation…',
  missingAuthorization: 'Cette page n’est accessible que depuis le parcours de connexion d’un agent (authorization_id manquant).',
  signInRequired: 'Connectez-vous d’abord à Kairo, puis revenez sur cette page pour approuver l’agent.',
  signIn: 'Se connecter',
  loadError: 'Impossible de charger cette demande d’autorisation. Elle a peut-être expiré ; relancez la connexion depuis votre agent.',
  approveError: 'L’approbation a échoué. Aucun accès n’a été accordé ; veuillez réessayer.',
  denyError: 'Le refus a échoué ; veuillez réessayer.',
  noScopesSelected: 'Sélectionnez au moins une permission, ou refusez la demande.',
  agentsTitle: 'Agents connectés',
  agentsIntro: 'Agents IA que vous avez autorisés à accéder à Kairo via MCP. La révocation prend effet immédiatement.',
  agentsEmpty: 'Aucun agent connecté pour le moment. Suivez les étapes ci-dessous pour connecter votre premier agent.',
  connectTitle: 'Connectez votre assistant IA',
  connectIntro: 'Kairo fonctionne avec Muse et tout client IA compatible MCP. Votre assistant ne voit que vos propres données, avec les permissions que vous approuvez ici.',
  serverUrlLabel: 'URL du serveur MCP de Kairo',
  copy: 'Copier',
  copied: 'Copié',
  museTitle: 'Dans l’application Muse',
  museSteps: [
    'Demandez à Muse de se connecter à Kairo, ou ajoutez un connecteur personnalisé avec l’URL du serveur ci-dessus.',
    'Quand Muse demande un identifiant client, collez l’identifiant Muse ci-dessous et laissez le secret client vide.',
    'Connectez-vous à Kairo et approuvez les permissions que vous souhaitez accorder.',
    'Demandez à Muse de vérifier votre compte Kairo. Il apparaîtra dans la liste ci-dessous.',
  ],
  museClientIdLabel: 'Identifiant client Muse (aucun secret requis)',
  otherTitle: 'Dans un autre client MCP',
  otherSteps: [
    'Ajoutez un serveur MCP distant avec l’URL du serveur ci-dessus.',
    'Le client s’enregistre automatiquement et ouvre la connexion Kairo.',
    'Approuvez les permissions que vous souhaitez accorder.',
  ],
  connectNote: 'Les agents ne peuvent jamais voir les notes verrouillées par PIN, les messages, les amis ou les réglages de sécurité du compte, et ne peuvent rien supprimer définitivement. Révoquez l’accès ici à tout moment.',
  agentsLoading: 'Chargement des agents connectés…',
  agentsLoadError: 'Impossible de charger les agents connectés.',
  grantedOn: (date: string) => `Connecté le ${date}`,
  lastUsed: (date: string) => `Dernière utilisation le ${date}`,
  revoked: 'Révoqué',
  revoke: 'Révoquer l’accès',
  revoking: 'Révocation…',
  revokeConfirm: (client: string) => `Révoquer ${client} ? Il perdra immédiatement l’accès à Kairo.`,
  savePermissions: 'Enregistrer les permissions',
  saving: 'Enregistrement…',
  saved: 'Permissions enregistrées.',
  saveError: 'Impossible d’enregistrer les permissions.',
  revokeError: 'Impossible de révoquer l’accès.',
  recentActivity: 'Activité récente des agents',
  activityEmpty: 'Aucune activité d’agent pour le moment.',
  activityOk: 'réussi',
  activityError: 'erreur',
  activityDenied: 'refusé',
  activityReplayed: 'rejoué',
  domains: {
    tasks: 'Tâches',
    inbox: 'Boîte de réception',
    notes: 'Notes (verrouillées par PIN exclues)',
    agenda: 'Agenda',
    goals: 'Objectifs et habitudes',
    daily: 'Journal quotidien',
    finance: 'Finances',
    books: 'Livres',
    projects: 'Projets',
  },
}

const locales = { en, fr }

export type McpStrings = typeof en

export function mcpStrings(locale: string): McpStrings {
  return locales[locale === 'fr' ? 'fr' : 'en']
}

export function formatMcpDate(iso: string, locale: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat(locale === 'fr' ? 'fr-FR' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

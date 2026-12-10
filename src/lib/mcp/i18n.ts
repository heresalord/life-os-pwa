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
  agentsEmpty: 'No agents connected yet. Connect one from your AI client using the Kairo MCP server URL.',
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
  agentsEmpty: 'Aucun agent connecté pour le moment. Connectez-en un depuis votre client IA avec l’URL du serveur MCP de Kairo.',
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

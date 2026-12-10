import React, { useState, useEffect, useRef, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  ChevronLeft,
  Plus,
  ArrowUp,
  MoreVertical,
  BellOff,
  Ban,
  Check,
  CheckCheck,
  Clock,
  Trash2,
  Edit2,
  Copy,
  Paperclip,
  X,
} from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import { useMessagesQuery } from '../../hooks/useMessagesQuery'
import { useConversationsQuery } from '../../hooks/useConversationsQuery'
import { useMessageMutations } from '../../hooks/useMessageMutations'
import { useFriendMutations } from '../../hooks/useFriendMutations'
import { AttachmentBubbleCard } from '../../components/messages/AttachmentBubbleCard'
import { SendAttachmentModal } from '../../components/messages/SendAttachmentModal'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { haptic } from '../../lib/haptic'
import type { Message, MessageAttachment } from '../../types/models'
import { useTranslation, type Translate } from '../../i18n'

function formatDateHeader(
  isoString: string,
  t: Translate,
  formatDate: (value: Date | string | number, options?: Intl.DateTimeFormatOptions) => string,
): string {
  const d = new Date(isoString)
  const now = new Date()
  const isToday =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear()

  if (isToday) return t('common.today')

  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (
    d.getDate() === yesterday.getDate() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getFullYear() === yesterday.getFullYear()
  ) {
    return t('common.yesterday')
  }

  return formatDate(d, { weekday: 'short', month: 'short', day: 'numeric' })
}

export function ConversationPage() {
  const { t, formatDate } = useTranslation()
  const { id: conversationId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { user } = useAuth()

  const { conversations } = useConversationsQuery()
  const { messages, isLoading } = useMessagesQuery(conversationId)
  const { sendMessage, unsendMessage, editMessage, muteConversation } =
    useMessageMutations(conversationId)
  const { blockUser } = useFriendMutations()

  const conversation = conversations.find(c => c.conversation_id === conversationId)

  const [inputText, setInputText] = useState('')
  const [stagedAttachment, setStagedAttachment] = useState<MessageAttachment | null>(null)
  const [attachmentModalOpen, setAttachmentModalOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [activeMessageMenuId, setActiveMessageMenuId] = useState<string | null>(null)

  // Edit message state
  const [editingMessage, setEditingMessage] = useState<Message | null>(null)
  const [editBodyText, setEditBodyText] = useState('')

  // Confirmation dialogs
  const [confirmUnsendId, setConfirmUnsendId] = useState<string | null>(null)
  const [confirmBlockOpen, setConfirmBlockOpen] = useState(false)
  const [errorNotice, setErrorNotice] = useState<string | null>(null)

  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  // Auto-scroll to bottom on messages update
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages.length])

  const peerDisplayName =
    conversation?.peer_display_name || conversation?.peer_username || t('domains.messages.friendFallback')
  const peerInitials = peerDisplayName.slice(0, 2).toUpperCase()
  const peerLastReadAt = conversation?.peer_last_read_at

  // Find latest message sent by current user to show Delivery / Read status
  const latestSentMessage = useMemo(() => {
    if (!user) return null
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].sender_id === user.id && !messages[i].deleted_at) {
        return messages[i]
      }
    }
    return null
  }, [messages, user])

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    const text = inputText.trim()
    if (!text && !stagedAttachment) return

    haptic('light')
    const toSendText = text || null
    const toSendAttachment = stagedAttachment

    setInputText('')
    setStagedAttachment(null)

    try {
      await sendMessage.mutateAsync({
        body: toSendText,
        kind: toSendAttachment ? 'attachment' : 'text',
        attachment: toSendAttachment,
      })
    } catch (err: unknown) {
      console.error('[ConversationPage] Send failed:', err)
      setInputText(toSendText || '')
      setStagedAttachment(toSendAttachment)
      setErrorNotice(t('domains.messages.sendFailed'))
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  const handleCopyText = (body: string | null) => {
    if (!body) return
    navigator.clipboard.writeText(body)
    haptic('light')
    setActiveMessageMenuId(null)
  }

  const handleStartEdit = (msg: Message) => {
    setEditingMessage(msg)
    setEditBodyText(msg.body || '')
    setActiveMessageMenuId(null)
  }

  const handleSaveEdit = async () => {
    if (!editingMessage || !editBodyText.trim()) return
    haptic('light')
    try {
      await editMessage.mutateAsync({
        messageId: editingMessage.id,
        newBody: editBodyText.trim(),
      })
      setEditingMessage(null)
    } catch (err: unknown) {
      console.error('[ConversationPage] Edit failed:', err)
      setErrorNotice(t('domains.messages.editFailed'))
    }
  }

  const handleExecuteUnsend = async () => {
    if (!confirmUnsendId) return
    haptic('light')
    try {
      await unsendMessage.mutateAsync(confirmUnsendId)
      setConfirmUnsendId(null)
      setActiveMessageMenuId(null)
    } catch (err: unknown) {
      console.error('[ConversationPage] Unsend failed:', err)
      setErrorNotice(t('domains.messages.unsendFailed'))
    }
  }

  const handleBlockPeer = async () => {
    if (!conversation?.peer_id) return
    haptic('medium')
    try {
      await blockUser.mutateAsync(conversation.peer_id)
      setConfirmBlockOpen(false)
      navigate('/messages')
    } catch (err: unknown) {
      console.error('[ConversationPage] Block failed:', err)
      setErrorNotice(t('domains.messages.blockFailed'))
    }
  }

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] max-w-2xl mx-auto -mx-4 -my-4 md:mx-auto md:my-0 md:rounded-3xl bg-bg border-x border-border/40 shadow-xs overflow-hidden select-none">
      {/* ── iOS iMessage Header ────────────────────────────────────── */}
      <div className="flex items-center justify-between px-3 py-2.5 bg-surface/90 backdrop-blur-md border-b border-border z-20 flex-shrink-0">
        <button
          onClick={() => navigate('/messages')}
          className="flex items-center gap-1 text-accent hover:text-accent/80 font-medium text-sm py-1 pr-2 rounded-lg transition-colors active:scale-95"
          aria-label={t('domains.messages.backToMessages')} title={t('domains.messages.backToMessages')}
        >
          <ChevronLeft size={22} className="-ml-1" />
          <span className="hidden sm:inline">{t('domains.messages.title')}</span>
        </button>

        {/* Contact Info (Center) */}
        <div className="flex flex-col items-center min-w-0 cursor-pointer">
          <div className="w-8 h-8 rounded-full bg-accent/15 border border-accent/25 flex items-center justify-center text-accent text-xs font-bold overflow-hidden shadow-xs">
            {conversation?.peer_avatar_url ? (
              <img
                src={conversation.peer_avatar_url}
                alt={peerDisplayName}
                className="w-full h-full object-cover"
              />
            ) : (
              peerInitials
            )}
          </div>
          <span className="text-xs font-semibold text-text truncate max-w-[160px] sm:max-w-[240px] mt-0.5">
            {peerDisplayName}
          </span>
          {conversation?.peer_username && (
            <span className="text-xs text-text-muted truncate">
              @{conversation.peer_username}
            </span>
          )}
        </div>

        {/* Action Menu (Right) */}
        <div className="relative">
          <button
            onClick={() => setMenuOpen(!menuOpen)}
            onKeyDown={e => { if (e.key === 'Escape') setMenuOpen(false) }}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={t('domains.messages.options')}
            className="p-2 min-w-11 min-h-11 flex items-center justify-center rounded-full text-text-muted hover:text-text hover:bg-surface-2 transition-colors"
            title={t('domains.messages.options')}
          >
            <MoreVertical size={18} />
          </button>

          {menuOpen && (
            <div role="menu" aria-label={t('domains.messages.chatSettings')} className="absolute right-0 top-full mt-1 w-60 max-w-[calc(100vw-2rem)] bg-surface border border-border rounded-2xl shadow-xl py-1 z-30 animate-fade-in divide-y divide-border/60">
              <div className="px-3 py-2 text-xs text-text-muted font-medium">
                {t('domains.messages.chatSettings')}
              </div>
              <button
                onClick={() => {
                  if (conversationId) {
                    muteConversation.mutate({
                      convId: conversationId,
                      muted: !conversation?.muted,
                    })
                  }
                  setMenuOpen(false)
                }}
                role="menuitem" className="w-full px-3 py-2 min-h-11 text-left text-xs text-text hover:bg-surface-2 flex items-center gap-2 transition-colors"
              >
                <BellOff size={14} className="text-text-muted" />
                <span className="break-words">{conversation?.muted ? t('domains.messages.unmute') : t('domains.messages.mute')}</span>
              </button>
              <button
                onClick={() => {
                  setConfirmBlockOpen(true)
                  setMenuOpen(false)
                }}
                role="menuitem" className="w-full px-3 py-2 min-h-11 text-left text-xs text-danger hover:bg-danger/10 flex items-center gap-2 transition-colors"
              >
                <Ban size={14} />
                <span className="break-words">{t('domains.messages.blockUser')}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {errorNotice && (
        <div role="alert" className="mx-4 mt-3 p-3 bg-danger/10 border border-danger/30 rounded-xl text-xs text-danger flex items-center justify-between gap-2 flex-shrink-0">
          <span>{errorNotice}</span>
          <button onClick={() => setErrorNotice(null)} aria-label={t('domains.messages.dismissError')} className="p-1 min-w-8 min-h-8 flex items-center justify-center rounded-lg hover:bg-danger/10">
            <X size={14} />
          </button>
        </div>
      )}

      {/* ── Message Bubble Stream ─────────────────────────────────── */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-bg/50"
      >
        {isLoading ? (
          <div role="status" aria-label={t('domains.messages.loadingMessages')} className="flex items-center justify-center h-full">
            <div className="w-6 h-6 border-2 border-accent/30 border-t-accent rounded-full animate-spin" />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-4">
            <div className="w-14 h-14 rounded-full bg-accent/10 text-accent flex items-center justify-center mb-3">
              <span className="text-xl">👋</span>
            </div>
            <h4 className="text-sm font-semibold text-text mb-1">
              {t('domains.messages.startChatting', { name: peerDisplayName })}
            </h4>
            <p className="text-xs text-text-muted max-w-xs">
              {t('domains.messages.emptyHint')}
            </p>
          </div>
        ) : (
          messages.map((msg, index) => {
            const isMe = msg.sender_id === user?.id
            const isLatestSent = latestSentMessage?.id === msg.id
            const isDeleted = !!msg.deleted_at
            const isOptimistic = msg.id.startsWith('opt-')
            const isAttachment = msg.kind === 'attachment' && !!msg.attachment

            // Date separator
            const prevMsg = messages[index - 1]
            const showDateHeader =
              !prevMsg ||
              new Date(msg.created_at).toDateString() !==
                new Date(prevMsg.created_at).toDateString()

            // 15-minute edit allowance
            const canEdit =
              isMe &&
              !isDeleted &&
              msg.kind === 'text' &&
              Date.now() - new Date(msg.created_at).getTime() < 15 * 60 * 1000

            // Read receipt computation
            const isRead =
              peerLastReadAt &&
              new Date(peerLastReadAt).getTime() >= new Date(msg.created_at).getTime()

            return (
              <React.Fragment key={msg.id}>
                {/* Centered Date Separator */}
                {showDateHeader && (
                  <div className="flex justify-center my-3">
                    <span className="px-3 py-1 bg-surface-2/60 border border-border/40 text-xs font-medium text-text-muted rounded-full shadow-2xs">
                      {formatDateHeader(msg.created_at, t, formatDate)}
                    </span>
                  </div>
                )}

                {/* Message Row */}
                <div
                  className={`flex flex-col group ${
                    isMe ? 'items-end' : 'items-start'
                  }`}
                >
                  {/* Deleted message view */}
                  {isDeleted ? (
                    <div className="px-3.5 py-2 rounded-2xl border border-dashed border-border bg-surface-2/30 text-xs italic text-text-muted max-w-[80%]">
                      {isMe ? t('domains.messages.unsentByYou') : t('domains.messages.messageUnsent')}
                    </div>
                  ) : (
                    <div className="relative flex items-center gap-1.5 max-w-[82%] sm:max-w-[75%]">
                      {/* Left action button (for my messages) */}
                      {isMe && !isOptimistic && (
                        <button
                          onClick={() =>
                            setActiveMessageMenuId(
                              activeMessageMenuId === msg.id ? null : msg.id
                            )
                          }
                          onKeyDown={e => { if (e.key === 'Escape') setActiveMessageMenuId(null) }}
                          aria-haspopup="menu"
                          aria-expanded={activeMessageMenuId === msg.id}
                          aria-label={t('domains.messages.messageActions')}
                          title={t('domains.messages.messageActions')}
                          className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 p-1 min-w-9 min-h-9 flex items-center justify-center text-text-muted hover:text-text rounded-full transition-opacity"
                        >
                          <MoreVertical size={14} />
                        </button>
                      )}

                      {/* Bubble */}
                      <div
                        className={`relative px-4 py-2.5 transition-all shadow-xs ${
                          isMe
                            ? 'bg-[#007AFF] text-white rounded-[20px] rounded-br-[4px]'
                            : 'bg-surface border border-border/60 text-text rounded-[20px] rounded-bl-[4px]'
                        } ${isOptimistic ? 'opacity-70' : ''}`}
                      >
                        {/* Attachment Card */}
                        {isAttachment && (
                          <div className="mb-1.5">
                            <AttachmentBubbleCard
                              attachment={(msg.attachment as unknown) as MessageAttachment}
                              isSender={isMe}
                            />
                          </div>
                        )}

                        {/* Text Body */}
                        {msg.body && (
                          <p className="text-sm leading-relaxed whitespace-pre-wrap break-words font-body">
                            {msg.body}
                          </p>
                        )}

                        {/* Edited Indicator */}
                        {msg.edited_at && (
                          <span
                            className={`text-xs block text-right mt-0.5 ${
                              isMe ? 'text-white/70' : 'text-text-muted'
                            }`}
                          >
                            {t('domains.messages.edited')}
                          </span>
                        )}
                      </div>

                      {/* Right action button (for peer messages) */}
                      {!isMe && (
                        <button
                          onClick={() =>
                            setActiveMessageMenuId(
                              activeMessageMenuId === msg.id ? null : msg.id
                            )
                          }
                          onKeyDown={e => { if (e.key === 'Escape') setActiveMessageMenuId(null) }}
                          aria-haspopup="menu"
                          aria-expanded={activeMessageMenuId === msg.id}
                          aria-label={t('domains.messages.messageActions')}
                          title={t('domains.messages.messageActions')}
                          className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 p-1 min-w-9 min-h-9 flex items-center justify-center text-text-muted hover:text-text rounded-full transition-opacity"
                        >
                          <MoreVertical size={14} />
                        </button>
                      )}

                      {/* Context Popover Menu */}
                      {activeMessageMenuId === msg.id && (
                        <div
                          role="menu"
                          aria-label={t('domains.messages.messageActions')}
                          className={`absolute bottom-full mb-1 z-30 bg-surface border border-border rounded-xl shadow-xl py-1 min-w-[160px] animate-fade-in ${
                            isMe ? 'right-0' : 'left-0'
                          }`}
                        >
                          {msg.body && (
                            <button
                              onClick={() => handleCopyText(msg.body)}
                              role="menuitem" className="w-full px-3 py-1.5 min-h-10 text-left text-xs text-text hover:bg-surface-2 flex items-center gap-2"
                            >
                              <Copy size={13} />
                              <span>{t('domains.messages.copy')}</span>
                            </button>
                          )}

                          {canEdit && (
                            <button
                              onClick={() => handleStartEdit(msg)}
                              role="menuitem" className="w-full px-3 py-1.5 min-h-10 text-left text-xs text-text hover:bg-surface-2 flex items-center gap-2"
                            >
                              <Edit2 size={13} />
                              <span>{t('common.edit')}</span>
                            </button>
                          )}

                          {isMe && (
                            <button
                              onClick={() => {
                                setConfirmUnsendId(msg.id)
                                setActiveMessageMenuId(null)
                              }}
                              role="menuitem" className="w-full px-3 py-1.5 min-h-10 text-left text-xs text-danger hover:bg-danger/10 flex items-center gap-2"
                            >
                              <Trash2 size={13} />
                              <span>{t('domains.messages.unsend')}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Delivery / Read / Sending status for latest sent message */}
                  {isMe && isLatestSent && !isDeleted && (
                    <div className="flex items-center gap-1 text-xs text-text-muted mt-1 px-1">
                      {isOptimistic ? (
                        <>
                          <Clock size={11} className="animate-spin text-accent" />
                          <span>{t('domains.messages.sending')}</span>
                        </>
                      ) : isRead ? (
                        <>
                          <CheckCheck size={12} className="text-[#007AFF]" />
                          <span>{t('domains.messages.read')}</span>
                        </>
                      ) : (
                        <>
                          <Check size={12} />
                          <span>{t('domains.messages.delivered')}</span>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </React.Fragment>
            )
          })
        )}
      </div>

      {/* ── Edit Message Overlay ──────────────────────────────────── */}
      {editingMessage && (
        <div className="p-3 bg-surface border-t border-border flex items-center gap-2 animate-slide-up">
          <div className="flex-1">
            <span className="text-xs font-semibold text-accent uppercase tracking-wider block mb-1">
              {t('domains.messages.editingMessage')}
            </span>
            <input
              type="text"
              aria-label={t('domains.messages.editMessageLabel')}
              value={editBodyText}
              onChange={e => setEditBodyText(e.target.value)}
              className="w-full bg-surface-2 border border-border rounded-xl px-3 py-1.5 text-xs text-text focus:border-accent"
              autoFocus
            />
          </div>
          <button
            onClick={handleSaveEdit}
            aria-label={t('common.save')}
            className="px-3 py-1.5 min-h-11 bg-accent text-white rounded-xl text-xs font-semibold hover:bg-accent/90"
          >
            {t('common.save')}
          </button>
          <button
            onClick={() => setEditingMessage(null)}
            aria-label={t('domains.messages.cancelEditing')}
            title={t('domains.messages.cancelEditing')}
            className="p-1.5 min-w-11 min-h-11 flex items-center justify-center text-text-muted hover:text-text rounded-xl"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* ── Staged Attachment Preview Chip ────────────────────────── */}
      {stagedAttachment && (
        <div className="px-4 py-2 bg-surface-2/60 border-t border-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Paperclip size={14} className="text-accent flex-shrink-0" />
            <span className="text-xs font-medium text-text truncate">
              {t('domains.messages.attachedItem', {
                type: t(`domains.messages.attachmentTypes.${stagedAttachment.type}`, stagedAttachment.type),
                title: String(stagedAttachment.snapshot.title || stagedAttachment.snapshot.text || t('domains.messages.attachedItemFallback')),
              })}
            </span>
          </div>
          <button
            onClick={() => setStagedAttachment(null)}
            className="p-1 min-w-9 min-h-9 flex items-center justify-center text-text-muted hover:text-danger rounded-full"
            title={t('domains.messages.removeAttachment')} aria-label={t('domains.messages.removeAttachment')}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* ── iOS iMessage Bottom Composer Capsule ──────────────────── */}
      <form
        onSubmit={handleSend}
        className="p-3 bg-surface/90 backdrop-blur-md border-t border-border flex items-end gap-2 flex-shrink-0"
      >
        {/* Attachment "+" button */}
        <button
          type="button"
          onClick={() => {
            haptic('light')
            setAttachmentModalOpen(true)
          }}
          className="w-11 h-11 rounded-full bg-surface-2 hover:bg-surface-3 text-text-secondary hover:text-text flex items-center justify-center transition-colors flex-shrink-0 active:scale-95"
          title={t('domains.messages.shareItem')} aria-label={t('domains.messages.shareItem')}
        >
          <Plus size={19} />
        </button>

        {/* Text Input Capsule */}
        <div className="flex-1 bg-surface-2 border border-border/80 focus-within:border-accent/40 rounded-[22px] px-4 py-2 min-h-[38px] max-h-32 flex items-center transition-colors shadow-inner">
          <textarea
            ref={inputRef}
            rows={1}
            value={inputText}
            onChange={e => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t('domains.messages.messagePlaceholder')} aria-label={t('domains.messages.messageLabel')}
            className="w-full bg-transparent text-sm text-text placeholder:text-text-muted resize-none max-h-24 leading-relaxed font-body"
          />
        </div>

        {/* Send Button */}
        <button
          type="submit"
          disabled={!inputText.trim() && !stagedAttachment}
          className={`w-11 h-11 rounded-full flex items-center justify-center transition-all flex-shrink-0 active:scale-95 ${
            inputText.trim() || stagedAttachment
              ? 'bg-[#007AFF] text-white shadow-sm hover:bg-[#007AFF]/90'
              : 'bg-surface-2 text-text-muted/40 cursor-not-allowed'
          }`}
          title={t('domains.messages.send')} aria-label={t('domains.messages.send')}
        >
          <ArrowUp size={18} strokeWidth={2.5} />
        </button>
      </form>

      {/* ── Attachment Picker Modal ───────────────────────────────── */}
      <SendAttachmentModal
        open={attachmentModalOpen}
        onClose={() => setAttachmentModalOpen(false)}
        onSelectAttachment={att => {
          setStagedAttachment(att)
          haptic('light')
        }}
      />

      {/* ── Unsend Confirmation Dialog ─────────────────────────────── */}
      <ConfirmDialog
        open={!!confirmUnsendId}
        onOpenChange={open => !open && setConfirmUnsendId(null)}
        title={t('domains.messages.unsendTitle')}
        description={t('domains.messages.unsendDescription')}
        confirmText={t('domains.messages.unsend')} cancelLabel={t('common.cancel')}
        variant="danger"
        onConfirm={handleExecuteUnsend}
      />

      {/* ── Block User Confirmation Dialog ─────────────────────────── */}
      <ConfirmDialog
        open={confirmBlockOpen}
        onOpenChange={setConfirmBlockOpen}
        title={t('domains.messages.blockTitle')}
        description={t('domains.messages.blockDescription', { name: peerDisplayName })}
        confirmText={t('domains.messages.blockConfirm')} cancelLabel={t('common.cancel')}
        variant="danger"
        onConfirm={handleBlockPeer}
      />
    </div>
  )
}


import * as Dialog from '@radix-ui/react-dialog'
import { X, Sun, Moon, BarChart2, Heart, BookOpen, Users, PenLine } from 'lucide-react'
import { useAppStore } from '../../store/useAppStore'
import { useNoteMutations } from '../../hooks/useNoteMutations'
import { useTranslation } from '../../i18n'

interface TemplatePickerProps {
  open: boolean
  onOpenChange: (v: boolean) => void
  onNoteCreated: (id: string) => void
}

type TemplateKey = 'morning' | 'evening' | 'weekly-review' | 'gratitude' | 'book-notes' | 'meeting-notes' | null

interface TemplateDef {
  key: TemplateKey
  icon: React.ComponentType<any>
  /** i18n key suffix under core.notes.template_*; label/description/content are
   *  generated in the active locale when a note is created. Existing user
   *  notes are never rewritten. */
  name: string
  folder: string
}

const TEMPLATES: TemplateDef[] = [
  { key: 'morning',       icon: Sun,       name: 'morning',       folder: 'Journal' },
  { key: 'evening',       icon: Moon,      name: 'evening',       folder: 'Journal' },
  { key: 'weekly-review', icon: BarChart2, name: 'weekly_review', folder: 'Journal' },
  { key: 'gratitude',     icon: Heart,     name: 'gratitude',     folder: 'Journal' },
  { key: 'book-notes',    icon: BookOpen,  name: 'book_notes',    folder: 'All' },
  { key: 'meeting-notes', icon: Users,     name: 'meeting_notes', folder: 'All' },
  { key: null,            icon: PenLine,   name: 'blank',         folder: 'All' },
]

export function TemplatePicker({ open, onOpenChange, onNoteCreated }: TemplatePickerProps) {
  const { t, formatDate } = useTranslation()
  const { selectedDate } = useAppStore()
  const { addNote } = useNoteMutations()

  const pick = (tmpl: TemplateDef) => {
    addNote.mutate(
      {
        title: tmpl.key
          ? `${t(`core.notes.template_${tmpl.name}_label`)} — ${formatDate(new Date(), { day: 'numeric', month: 'short' })}`
          : t('core.notes.untitled_note'),
        content: t(`core.notes.template_${tmpl.name}_content`),
        date: selectedDate,
        template: tmpl.key,
        folder: tmpl.folder,
      },
      {
        onSuccess: note => {
          if (!note) return
          onOpenChange(false)
          onNoteCreated(note.id)
        },
      }
    )
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/85 backdrop-blur-sm" />
        <Dialog.Content className="fixed z-50 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-lg bg-surface border border-border rounded-2xl shadow-2xl p-5 max-h-[90vh] overflow-y-auto">
          <div className="flex items-center justify-between mb-4">
            <div>
              <Dialog.Title className="text-base font-display text-text">{t('core.notes.new_note')}</Dialog.Title>
              <p className="text-xs text-text-muted mt-0.5">{t('core.notes.pick_template')}</p>
            </div>
            <Dialog.Close asChild>
              <button type="button" aria-label={t('common.close')} className="text-text-muted hover:text-text transition-colors min-h-11 min-w-11 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-accent rounded-lg">
                <X size={18} />
              </button>
            </Dialog.Close>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {TEMPLATES.map(tmpl => {
              const Icon = tmpl.icon
              return (
                <button
                  key={tmpl.key ?? 'blank'}
                  onClick={() => pick(tmpl)}
                  className="flex flex-col items-start gap-3 p-4 rounded-xl border border-border bg-surface-2 hover:border-accent hover:bg-accent/5 transition-all text-left group"
                >
                  <div className="w-8 h-8 rounded-lg bg-accent/10 border border-accent/15 flex items-center justify-center text-accent group-hover:scale-105 transition-transform flex-shrink-0">
                    <Icon size={16} />
                  </div>
                  <div>
                    <div className="text-sm font-medium text-text group-hover:text-accent transition-colors">
                      {t(`core.notes.template_${tmpl.name}_label`)}
                    </div>
                    <div className="text-xs text-text-muted leading-snug mt-0.5">
                      {t(`core.notes.template_${tmpl.name}_description`)}
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

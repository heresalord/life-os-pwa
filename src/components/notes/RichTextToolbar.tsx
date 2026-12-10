import React from 'react'
import { Bold, Italic, Heading1, Heading2, Link, List, Code, ListTodo, CheckSquare } from 'lucide-react'
import { useTranslation } from '../../i18n'

interface RichTextToolbarProps {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  onBodyChange: (newBody: string) => void
  body: string
  /** Optional — shows a "Create task" button that hands off the current
   *  selection (or falls back to the note title) to the parent. */
  onCreateTask?: () => void
}

function wrapSelection(
  textarea: HTMLTextAreaElement,
  before: string,
  after: string,
  placeholder: string
): string {
  const { selectionStart: start, selectionEnd: end, value } = textarea
  const selected = value.slice(start, end) || placeholder
  const newText = value.slice(0, start) + before + selected + after + value.slice(end)
  // Restore cursor/selection
  const newStart = start + before.length
  const newEnd = newStart + selected.length
  requestAnimationFrame(() => {
    textarea.focus()
    textarea.setSelectionRange(newStart, newEnd)
  })
  return newText
}

function prefixLines(
  textarea: HTMLTextAreaElement,
  prefix: string
): string {
  const { selectionStart: start, selectionEnd: end, value } = textarea
  // Find the beginning of the first line
  const lineStart = value.lastIndexOf('\n', start - 1) + 1
  const lineEnd = value.indexOf('\n', end)
  const regionEnd = lineEnd === -1 ? value.length : lineEnd
  const lines = value.slice(lineStart, regionEnd).split('\n')
  const prefixed = lines.map(l => prefix + l).join('\n')
  const newText = value.slice(0, lineStart) + prefixed + value.slice(regionEnd)
  const newPos = lineStart + prefixed.length
  requestAnimationFrame(() => {
    textarea.focus()
    textarea.setSelectionRange(newPos, newPos)
  })
  return newText
}

const TOOLS = [
  {
    id: 'Bold', labelKey: 'core.notes.tool_bold',
    icon: <Bold size={13} strokeWidth={2.5} />,
  },
  {
    id: 'Italic', labelKey: 'core.notes.tool_italic',
    icon: <Italic size={13} strokeWidth={2.5} />,
  },
  {
    id: 'H1', labelKey: 'core.notes.tool_h1',
    icon: <Heading1 size={13} strokeWidth={2.5} />,
  },
  {
    id: 'H2', labelKey: 'core.notes.tool_h2',
    icon: <Heading2 size={13} strokeWidth={2.5} />,
  },
  {
    id: 'Checklist', labelKey: 'core.notes.tool_checklist',
    icon: <CheckSquare size={13} strokeWidth={2.5} />,
  },
  {
    id: 'List', labelKey: 'core.notes.tool_list',
    icon: <List size={13} strokeWidth={2.5} />,
  },
  {
    id: 'Link', labelKey: 'core.notes.tool_link',
    icon: <Link size={13} strokeWidth={2.5} />,
  },
  {
    id: 'Code', labelKey: 'core.notes.tool_code',
    icon: <Code size={13} strokeWidth={2.5} />,
  },
]

export function RichTextToolbar({ textareaRef, onBodyChange, onCreateTask }: RichTextToolbarProps) {
  const { t } = useTranslation()
  const apply = (fn: (ta: HTMLTextAreaElement) => string) => {
    const ta = textareaRef.current
    if (!ta) return
    onBodyChange(fn(ta))
  }

  const handleToolAction = (label: string) => {
    apply(ta => {
      switch (label) {
        case 'Bold':
          return wrapSelection(ta, '**', '**', t('core.notes.placeholder_bold'))
        case 'Italic':
          return wrapSelection(ta, '*', '*', t('core.notes.placeholder_italic'))
        case 'H1':
          return prefixLines(ta, '# ')
        case 'H2':
          return prefixLines(ta, '## ')
        case 'Link': {
          const { selectionStart: s, selectionEnd: e, value } = ta
          const selected = value.slice(s, e) || t('core.notes.placeholder_link')
          const newText = value.slice(0, s) + `[${selected}](url)` + value.slice(e)
          requestAnimationFrame(() => {
            ta.focus()
            // Select the "url" part
            const urlStart = s + selected.length + 3
            ta.setSelectionRange(urlStart, urlStart + 3)
          })
          return newText
        }
        case 'Checklist':
          return prefixLines(ta, '- [ ] ')
        case 'List':
          return prefixLines(ta, '- ')
        case 'Code': {
          const { selectionStart: s, selectionEnd: e, value } = ta
          const selected = value.slice(s, e)
          const isMultiLine = selected.includes('\n')
          if (isMultiLine) {
            return wrapSelection(ta, '```\n', '\n```', t('core.notes.placeholder_code'))
          }
          return wrapSelection(ta, '`', '`', t('core.notes.placeholder_code'))
        }
        default:
          return ta.value
      }
    })
  }

  return (
    <div role="toolbar" aria-label={t('core.notes.toolbar_label')} className="flex-shrink-0 px-3 py-2 border-b border-border bg-surface">
      {/* Floating pill toolbar, horizontally scrollable — matches iOS 26 Notes'
          adaptive formatting bar rather than a flat, full-width bordered strip. */}
      <div className="flex items-center gap-0.5 w-fit max-w-full overflow-x-auto scrollbar-none px-1.5 py-1 rounded-full bg-surface-2/70 backdrop-blur-md border border-border/60 shadow-sm">
        {TOOLS.map((tool, i) => (
          <React.Fragment key={tool.id}>
            {i === 4 && <div className="w-px h-4 bg-border/70 mx-1 flex-shrink-0" />}
            <button
              type="button"
              title={t(tool.labelKey)}
              aria-label={t(tool.labelKey)}
              onMouseDown={e => {
                e.preventDefault() // don't steal textarea focus
                handleToolAction(tool.id)
              }}
              onClick={e => {
                // Keyboard activation (Enter/Space) fires click without mousedown focus steal.
                if (e.detail === 0) handleToolAction(tool.id)
              }}
              className="flex items-center justify-center w-11 h-11 rounded-full text-text-muted hover:text-text hover:bg-surface transition-colors text-xs font-medium flex-shrink-0 focus-visible:outline-2 focus-visible:outline-accent"
            >
              {tool.icon}
            </button>
          </React.Fragment>
        ))}
        {onCreateTask && (
          <>
            <div className="w-px h-4 bg-border/70 mx-1 flex-shrink-0" />
            <button
              type="button"
              title={t('core.notes.tool_create_task')}
              aria-label={t('core.notes.tool_create_task')}
              onMouseDown={e => {
                e.preventDefault()
                onCreateTask()
              }}
              onClick={e => { if (e.detail === 0) onCreateTask() }}
              className="flex items-center justify-center w-11 h-11 rounded-full text-text-muted hover:text-accent hover:bg-accent/10 transition-colors text-xs font-medium flex-shrink-0 focus-visible:outline-2 focus-visible:outline-accent"
            >
              <ListTodo size={13} strokeWidth={2.5} />
            </button>
          </>
        )}
      </div>
    </div>
  )
}

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  ArrowLeft,
  Check,
  Copy,
  DownloadSimple,
  GithubLogo,
  Heart,
  List,
  X,
} from '@phosphor-icons/react'
import { businessURL, isOffline, site, sourceURL, supportURL } from '../config'

export function Logo({ small = false }: { small?: boolean }) {
  return (
    <span className={'brand inline-flex items-center gap-2.5 ' + (small ? 'small' : '')}>
      <svg viewBox="0 0 36 36" width="36" height="36" role="presentation" aria-hidden>
        <path d="M3 11.5 19.5 3 33 9.8 16.4 18.4Z" fill="#1c7457" />
        <path d="M3 14.9 16.4 21.8 33 13.2V18L16.4 26.6 3 19.7Z" fill="#1c7457" />
        <path d="M3 23.1 16.4 30 33 21.4V25.6L16.4 34.2 3 27.3Z" fill="#1c7457" />
        <path d="m9.5 11.4 10-5.1 3.5 1.8-10 5.1Z" fill="#fafbf7" />
      </svg>
      <span>Subnet Books</span>
    </span>
  )
}

export function External({
  href,
  children,
  className = '',
  title,
}: {
  href: string
  children: ReactNode
  className?: string
  title?: string
}) {
  return (
    <a href={href} title={title} target="_blank" rel="noreferrer noopener" className={className}>
      {children}
    </a>
  )
}

export function Header({
  review,
  onHome,
  onGuide,
}: {
  review: boolean
  onHome: () => void
  onGuide: () => void
}) {
  const [mobile, setMobile] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!mobile) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobile(false)
        trigger.current?.focus()
      }
    }
    const onOutside = (event: Event) => {
      const target = event.target
      if (
        target instanceof Node &&
        !trigger.current?.contains(target) &&
        !menu.current?.contains(target)
      )
        setMobile(false)
    }
    const desktop = window.matchMedia('(min-width:768px)')
    const onResize = () => {
      if (desktop.matches) setMobile(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onOutside)
    document.addEventListener('focusin', onOutside)
    desktop.addEventListener('change', onResize)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onOutside)
      document.removeEventListener('focusin', onOutside)
      desktop.removeEventListener('change', onResize)
    }
  }, [mobile])
  return (
    <header className="mast relative">
      <div className="wrap flex h-full items-center justify-between">
        <button
          className="grid shrink-0 place-items-center rounded"
          onClick={onHome}
          aria-label="Subnet Books home"
        >
          <Logo />
        </button>
        <nav className="hidden md:flex items-center gap-7" aria-label="Main">
          {review && (
            <button className="navlink" onClick={onHome}>
              <ArrowLeft />
              Start over
            </button>
          )}
          <button className="navlink" onClick={onGuide}>
            How it works
          </button>
          {!isOffline() && (
            <a className="navlink" download href="./subnet-books.zip">
              <DownloadSimple />
              Offline copy
            </a>
          )}
          <External href={sourceURL} className="navlink">
            <GithubLogo weight="fill" />
            GitHub
            <ArrowUpRight className="tiny" />
          </External>
          <External href={supportURL()} className="support-link">
            <Heart weight="regular" />
            Support
          </External>
        </nav>
        <button
          ref={trigger}
          className="icon-button md:hidden"
          aria-label={mobile ? 'Close menu' : 'Open menu'}
          aria-expanded={mobile}
          onClick={() => setMobile(!mobile)}
        >
          {mobile ? <X /> : <List />}
        </button>
      </div>
      {mobile && (
        <nav
          ref={menu}
          className="mobile-nav md:hidden"
          aria-label="Mobile"
          onClick={() => setMobile(false)}
        >
          {review && (
            <button className="navlink" onClick={onHome}>
              <ArrowLeft />
              Start over
            </button>
          )}
          <button className="navlink" onClick={onGuide}>
            How it works
          </button>
          {!isOffline() && (
            <a className="navlink" download href="./subnet-books.zip">
              Download offline copy
            </a>
          )}
          <External href={sourceURL} className="navlink">
            Source on GitHub
            <ArrowUpRight />
          </External>
          <External href={supportURL()} className="navlink">
            Support the project
            <Heart />
          </External>
        </nav>
      )}
    </header>
  )
}

export function Footer({ onPrivacy }: { onPrivacy: () => void }) {
  return (
    <footer className="wrap footer flex flex-wrap gap-y-4 gap-x-6 items-center justify-between">
      <span>
        <strong>Subnet Books</strong>
        <span className="mx-2" aria-hidden>
          {' '}
          /{' '}
        </span>
        by Cairn Works
      </span>
      <nav className="flex flex-wrap gap-5" aria-label="Secondary">
        <button onClick={onPrivacy}>Privacy & limits</button>
        <External href={businessURL()}>Custom imports</External>
        <External href={supportURL()}>Support development</External>
        {isOffline() && <External href={site}>Website</External>}
      </nav>
    </footer>
  )
}

export function Modal({
  title,
  onClose,
  children,
  wide = false,
  sub,
  locked = false,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
  sub?: string
  locked?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const el = ref.current!
    const last = document.activeElement
    el.showModal()
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      el.close()
      document.body.style.overflow = overflow
      if (last instanceof HTMLElement && last.isConnected) last.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        if (!locked) onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current && !locked) onClose()
      }}
      className={'modal ' + (wide ? 'wide' : '')}
    >
      <div className="modal-inner">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            {sub && <p className="eyebrow mb-1.5">{sub}</p>}
            <h2 id={id}>{title}</h2>
          </div>
          <button
            aria-label="Close"
            disabled={locked}
            onClick={onClose}
            className="icon-button -mt-1 -mr-1"
          >
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [state, set] = useState('')
  useEffect(() => {
    if (state) {
      const id = setTimeout(() => set(''), 2500)
      return () => clearTimeout(id)
    }
  }, [state])
  return (
    <button
      title={label}
      aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          set('Copied')
        } catch {
          set('Select manually')
        }
      }}
      className="link"
    >
      <span aria-live="polite">{state || label}</span>
      {state === 'Copied' ? <Check /> : <Copy />}
    </button>
  )
}

export function Notice({ children, onDismiss }: { children: ReactNode; onDismiss?: () => void }) {
  return (
    <div className="notice flex items-start justify-between gap-3" role="alert">
      <div>{children}</div>
      {onDismiss && (
        <button onClick={onDismiss} aria-label="Dismiss" className="icon-button">
          <X />
        </button>
      )}
    </div>
  )
}

export function plural(value: number, unit: string, many = unit + 's') {
  return value.toLocaleString('en-US') + ' ' + (value === 1 ? unit : many)
}

export function Progress({ cancel, workbook = false }: { cancel: () => void; workbook?: boolean }) {
  return (
    <div role="status" className="py-6">
      <div className="progress mb-5" aria-hidden>
        <span />
      </div>
      <h3>{workbook ? 'Building your workbook…' : 'Checking rows locally…'}</h3>
      <p className="description my-3">
        Large reports may take a few moments. Your data stays in this tab.
      </p>
      <button className="btn" onClick={cancel}>
        Cancel
      </button>
    </div>
  )
}

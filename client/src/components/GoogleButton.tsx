import { useEffect, useRef } from 'react'

// Just the parts of Google's sign-in script that we use.
type GoogleId = {
  initialize: (options: {
    client_id: string
    callback: (response: { credential: string }) => void
  }) => void
  renderButton: (element: HTMLElement, options: Record<string, string>) => void
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } }
  }
}

const SCRIPT_URL = 'https://accounts.google.com/gsi/client'

// Loads Google's script once, even if the button is shown many times.
function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT_URL
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Could not load Google sign-in'))
    document.head.appendChild(script)
  })
}

type Props = {
  clientId: string
  onCredential: (credential: string) => void
  onError: (message: string) => void
}

// Shows Google's official "Sign in with Google" button.
export function GoogleButton({ clientId, onCredential, onError }: Props) {
  const buttonRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    loadGoogleScript()
      .then(() => {
        const google = window.google!.accounts.id
        google.initialize({
          client_id: clientId,
          callback: (response) => onCredential(response.credential),
        })
        if (buttonRef.current) {
          google.renderButton(buttonRef.current, { theme: 'outline', size: 'large' })
        }
      })
      .catch((error: Error) => onError(error.message))
  }, [clientId, onCredential, onError])

  return <div ref={buttonRef} />
}

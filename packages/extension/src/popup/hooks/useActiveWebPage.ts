import { useEffect, useState } from 'react'

/** Whether the tab beside the wallet is a web page. */
export function useActiveWebPage(): boolean {
  const [isWebPage, setIsWebPage] = useState(false)
  useEffect(() => {
    let current = true
    const refresh = () =>
      void chrome.tabs
        .query({ active: true, currentWindow: true })
        .then(([tab]) => current && setIsWebPage(/^https?:/.test(tab?.url ?? '')))
        .catch(() => {})
    chrome.tabs.onActivated.addListener(refresh)
    chrome.tabs.onUpdated.addListener(refresh)
    refresh()
    return () => {
      current = false
      chrome.tabs.onActivated.removeListener(refresh)
      chrome.tabs.onUpdated.removeListener(refresh)
    }
  }, [])
  return isWebPage
}

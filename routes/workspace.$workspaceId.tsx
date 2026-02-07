import { useState, useEffect } from 'react'
import { Frame } from 'eggplant/react'
import type { RouteProps } from '../generated/eggplant.types'

export default function Workspace({ workspace, channel, membership }: RouteProps['/workspace/:workspaceId']) {
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)

  useEffect(() => {
    setCurrentUserId(localStorage.getItem('currentUserId'))
  }, [])

  const currentMember = membership.find(m => m.userId === currentUserId)

  return (
    <div className="flex h-screen font-sans">
      {/* Sidebar */}
      <nav className="w-60 bg-[#3f0e40] text-white p-4 shrink-0 flex flex-col">
        <h2 className="text-xl font-bold mb-4">{workspace?.name ?? ''}</h2>

        <h3 className="text-xs uppercase opacity-70">Channels</h3>
        <ul className="list-none p-0">
          {channel.map(ch => (
            <li key={ch.id} className="py-1">
              <a href={`?main=/channel/${ch.id}`} className="text-[#cdb4db] no-underline">
                # {ch.name}
              </a>
            </li>
          ))}
        </ul>

        <h3 className="text-xs uppercase opacity-70 mt-6">
          Members ({membership.length})
        </h3>
        <ul className="list-none p-0">
          {membership.map(m => (
            <li key={m.userId} className="py-1 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#2bac76] inline-block" />
              <a href={`?profile=/user/${m.userId}`} className="text-[#cdb4db] no-underline">
                {m.member?.name ?? 'Unknown'}
              </a>
              {m.role === 'admin' && <span className="text-[0.7em] opacity-60">admin</span>}
            </li>
          ))}
        </ul>

        <div className="mt-auto pt-4 border-t border-white/20">
          {currentMember ? (
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#2bac76] inline-block" />
              <span className="text-sm">{currentMember.member?.name}</span>
            </div>
          ) : (
            <a href="/register" className="text-[#cdb4db] text-sm no-underline">
              Sign in / Register
            </a>
          )}
        </div>
      </nav>

      {/* Main content: named frame reads from ?main= in URL */}
      <main className="flex-1 flex flex-col">
        <Frame
          name="main"
          defaultSrc={channel[0] ? `/channel/${channel[0].id}` : undefined}
          fallback={<p className="p-4">Loading chat...</p>}
        />
      </main>

      {/* User profile: frame renders its own modal when targeted via ?profile= */}
      <Frame name="profile" />
    </div>
  )
}

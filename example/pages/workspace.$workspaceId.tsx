import React from 'react'
import { Frame } from '../../src/react/Frame'
import type { RouteProps } from '../generated/views.types'

export default function Workspace({ workspace, channel, membership }: RouteProps['/workspace/:workspaceId']) {
  const defaultChannel = channel[0]

  return (
    <div className="flex h-screen font-sans">
      {/* Sidebar */}
      <nav className="w-60 bg-[#3f0e40] text-white p-4 shrink-0">
        <h2 className="text-xl font-bold mb-4">{workspace?.name ?? ''}</h2>

        <h3 className="text-xs uppercase opacity-70">Channels</h3>
        <ul className="list-none p-0">
          {channel.map(ch => (
            <li key={ch.id} className="py-1">
              <a href={`/channel/${ch.id}`} className="text-[#cdb4db] no-underline">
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
              <a href={`/user/${m.userId}`} className="text-[#cdb4db] no-underline">
                {m.member?.name ?? 'Unknown'}
              </a>
              {m.role === 'admin' && <span className="text-[0.7em] opacity-60">admin</span>}
            </li>
          ))}
        </ul>
      </nav>

      {/* Main content: embed the first channel as a Frame */}
      <main className="flex-1 flex flex-col">
        {defaultChannel ? (
          <Frame src={`/channel/${defaultChannel.id}`} fallback={<p className="p-4">Loading chat...</p>} />
        ) : (
          <p className="p-4">No channels yet.</p>
        )}
      </main>
    </div>
  )
}

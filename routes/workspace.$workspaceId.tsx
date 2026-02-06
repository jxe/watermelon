import { useState } from 'react'
import { Frame } from 'eggplant/react'
import type { RouteProps } from '../generated/eggplant.types'

export default function Workspace({ workspace, channel, membership }: RouteProps['/workspace/:workspaceId']) {
  const [activeChannelId, setActiveChannelId] = useState(channel[0]?.id)
  const [profileUserId, setProfileUserId] = useState<string | null>(null)

  return (
    <div className="flex h-screen font-sans">
      {/* Sidebar */}
      <nav className="w-60 bg-[#3f0e40] text-white p-4 shrink-0">
        <h2 className="text-xl font-bold mb-4">{workspace?.name ?? ''}</h2>

        <h3 className="text-xs uppercase opacity-70">Channels</h3>
        <ul className="list-none p-0">
          {channel.map(ch => (
            <li key={ch.id} className="py-1">
              <button
                onClick={() => setActiveChannelId(ch.id)}
                className={`bg-transparent border-none cursor-pointer text-left w-full px-0 ${
                  ch.id === activeChannelId ? 'text-white font-bold' : 'text-[#cdb4db]'
                }`}
              >
                # {ch.name}
              </button>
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
              <button
                onClick={() => setProfileUserId(m.userId)}
                className="bg-transparent border-none cursor-pointer text-[#cdb4db] p-0 text-left"
              >
                {m.member?.name ?? 'Unknown'}
              </button>
              {m.role === 'admin' && <span className="text-[0.7em] opacity-60">admin</span>}
            </li>
          ))}
        </ul>
      </nav>

      {/* Main content: embed the selected channel as a Frame */}
      <main className="flex-1 flex flex-col">
        {activeChannelId ? (
          <Frame src={`/channel/${activeChannelId}`} fallback={<p className="p-4">Loading chat...</p>} />
        ) : (
          <p className="p-4">No channels yet.</p>
        )}
      </main>

      {/* User profile modal */}
      {profileUserId && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
          onClick={(e) => { if (e.target === e.currentTarget) setProfileUserId(null) }}
        >
          <div className="bg-white rounded-lg shadow-xl w-[480px] max-h-[80vh] overflow-y-auto relative">
            <button
              onClick={() => setProfileUserId(null)}
              className="absolute top-3 right-3 bg-transparent border-none text-gray-400 hover:text-gray-700 cursor-pointer text-xl leading-none"
            >
              &times;
            </button>
            <div className="p-6">
              <Frame
                src={`/user/${profileUserId}`}
                fallback={<p className="text-gray-400">Loading profile...</p>}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

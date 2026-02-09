import { useState, useEffect } from 'react'
import { Frame } from 'watermelon/react'
import { mutate, type RouteProps } from '../generated/watermelon.types'

export const mutations = {
  sendMessage: mutate('message', 'create',
    (params, input: { body: string; authorId: string }) => ({
      data: { channelId: params.channelId, body: input.body, authorId: input.authorId },
    })
  ),
}

export default function Channel({ channel, message }: RouteProps['/channel/:channelId']) {
  const [text, setText] = useState('')
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)

  useEffect(() => {
    setCurrentUserId(localStorage.getItem('currentUserId'))
  }, [])
  const messages = [...message].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt))

  return (
    <div className="flex flex-col h-full">
      {/* Channel header */}
      <header className="px-5 py-3 border-b border-gray-300">
        <h2 className="text-lg font-bold m-0">#{channel?.name}</h2>
        {channel?.topic && <p className="mt-1 text-gray-500 text-sm">{channel.topic}</p>}
      </header>

      {/* Messages + optional detail panel */}
      <div className="flex-1 flex overflow-hidden">
        {/* Message list */}
        <div className="flex-1 overflow-y-auto px-5 py-3">
          {messages.length === 0 && (
            <p className="text-gray-400">No messages yet. Start the conversation!</p>
          )}
          {messages.map(msg => (
            <div
              key={msg.id}
              onClick={() => setSelectedMessageId(selectedMessageId === msg.id ? null : msg.id)}
              className={`mb-4 flex gap-3 cursor-pointer p-2 rounded ${selectedMessageId === msg.id ? 'bg-indigo-50' : ''}`}
            >
              <div className="w-9 h-9 rounded bg-gray-200 flex items-center justify-center text-sm font-bold shrink-0">
                {msg.author?.avatar ? msg.author.avatar.charAt(0).toUpperCase() : (msg.author?.name ?? '?').charAt(0)}
              </div>
              <div>
                <div className="flex items-baseline gap-2">
                  <strong>{msg.author?.name ?? 'Unknown'}</strong>
                  <time className="text-xs text-gray-400">{String(msg.createdAt)}</time>
                </div>
                <p className="mt-1">{msg.body}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Message detail panel (Frame) */}
        {selectedMessageId && (
          <aside className="w-[360px] border-l border-gray-300 overflow-y-auto">
            <Frame
              name="detail"
              src={`/channel/${channel?.id}/message/${selectedMessageId}`}
              fallback={<p className="p-4 text-gray-400">Loading detail...</p>}
            />
          </aside>
        )}
      </div>

      {/* Compose area */}
      {currentUserId ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            const body = text.trim()
            if (!body) return
            setText('')
            await mutations.sendMessage({ body, authorId: currentUserId })
          }}
          className="px-5 py-3 border-t border-gray-300"
        >
          <input
            type="text"
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder={`Message #${channel?.name}`}
            className="w-full border border-gray-300 rounded px-3 py-2 text-sm"
          />
        </form>
      ) : (
        <div className="px-5 py-3 border-t border-gray-300">
          <a href="/register" className="text-[#1264a3] text-sm">Register to send messages</a>
        </div>
      )}
    </div>
  )
}

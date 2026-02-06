import React, { useState } from 'react'
import { Frame } from '../../src/react/Frame'
import { mutate, type RouteViews } from '../generated/views.types'

export const mutations = {
  sendMessage: mutate('message', 'create',
    (params, input: { body: string; authorId: string }) => ({
      data: { channelId: params.channelId, body: input.body, authorId: input.authorId },
    })
  ),
}

export const shape = ({ channel, message, author }: RouteViews['/channel/:channelId']) => {
  const messages = message
    .map(m => {
      const a = author.find(a => a.messageAuthorId === m.messageAuthorId)
      return {
        id: m.messageId,
        body: m.messageBody,
        createdAt: m.messageCreatedAt,
        authorId: m.messageAuthorId,
        authorName: a?.authorName ?? 'Unknown',
        authorAvatar: a?.authorAvatar ?? null,
      }
    })
    .sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt))

  return {
    channelId: (channel[0] as any)?._pk as string ?? '',
    channelName: channel[0]?.channelName ?? '',
    topic: channel[0]?.channelTopic ?? null,
    messages,
  }
}

type Props = ReturnType<typeof shape>

export default function Channel({ channelId, channelName, topic, messages }: Props) {
  const [text, setText] = useState('')
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const body = text.trim()
    if (!body) return
    setText('')
    await mutations.sendMessage({ body, authorId: 'user-1' })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Channel header */}
      <header style={{ padding: '12px 20px', borderBottom: '1px solid #e0e0e0' }}>
        <h2 style={{ margin: 0 }}>#{channelName}</h2>
        {topic && <p style={{ margin: '4px 0 0', color: '#666', fontSize: '0.9em' }}>{topic}</p>}
      </header>

      {/* Messages + optional detail panel */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        {/* Message list */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '12px 20px' }}>
          {messages.length === 0 && (
            <p style={{ color: '#999' }}>No messages yet. Start the conversation!</p>
          )}
          {messages.map(msg => (
            <div
              key={msg.id}
              onClick={() => setSelectedMessageId(selectedMessageId === msg.id ? null : msg.id)}
              style={{
                marginBottom: '1em', display: 'flex', gap: 12, cursor: 'pointer',
                padding: '8px', borderRadius: 4,
                background: selectedMessageId === msg.id ? '#f0f0ff' : 'transparent',
              }}
            >
              <div style={{
                width: 36, height: 36, borderRadius: 4, background: '#e0e0e0',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '0.8em', fontWeight: 'bold', flexShrink: 0,
              }}>
                {msg.authorAvatar ? msg.authorAvatar.charAt(0).toUpperCase() : msg.authorName.charAt(0)}
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                  <strong>{msg.authorName}</strong>
                  <time style={{ fontSize: '0.75em', color: '#999' }}>{String(msg.createdAt)}</time>
                </div>
                <p style={{ margin: '4px 0 0' }}>{msg.body}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Message detail panel (Frame) */}
        {selectedMessageId && (
          <aside style={{ width: 360, borderLeft: '1px solid #e0e0e0', overflowY: 'auto' }}>
            <Frame
              src={`/channel/${channelId}/message/${selectedMessageId}`}
              fallback={<p style={{ padding: '1em', color: '#999' }}>Loading detail...</p>}
            />
          </aside>
        )}
      </div>

      {/* Compose area */}
      <form onSubmit={handleSubmit} style={{ padding: '12px 20px', borderTop: '1px solid #e0e0e0' }}>
        <input
          type="text"
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={`Message #${channelName}`}
          style={{
            width: '100%', border: '1px solid #ccc', borderRadius: 4,
            padding: '8px 12px', fontSize: '0.9em', boxSizing: 'border-box',
          }}
        />
      </form>
    </div>
  )
}

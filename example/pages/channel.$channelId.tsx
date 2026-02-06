import React from 'react'
import { Frame } from '../../src/react/Frame'
import type { RouteViews } from '../generated/views.types'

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
    channelName: channel[0]?.channelName ?? '',
    topic: channel[0]?.channelTopic ?? null,
    messages,
  }
}

type Props = ReturnType<typeof shape>

export default function Channel({ channelName, topic, messages }: Props) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Channel header */}
      <header style={{ padding: '12px 20px', borderBottom: '1px solid #e0e0e0' }}>
        <h2 style={{ margin: 0 }}>#{channelName}</h2>
        {topic && <p style={{ margin: '4px 0 0', color: '#666', fontSize: '0.9em' }}>{topic}</p>}
      </header>

      {/* Messages */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 20px' }}>
        {messages.length === 0 && (
          <p style={{ color: '#999' }}>No messages yet. Start the conversation!</p>
        )}
        {messages.map(msg => (
          <div key={msg.id} style={{ marginBottom: '1em', display: 'flex', gap: 12 }}>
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

      {/* Compose area (static placeholder) */}
      <div style={{ padding: '12px 20px', borderTop: '1px solid #e0e0e0' }}>
        <div style={{
          border: '1px solid #ccc', borderRadius: 4, padding: '8px 12px',
          color: '#999', fontSize: '0.9em',
        }}>
          Message #{channelName}
        </div>
      </div>
    </div>
  )
}

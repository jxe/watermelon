import type { RouteProps } from '../generated/watermelon.types'

export default function MessageDetail({ channel, message }: RouteProps['/channel/:channelId/message/:messageId']) {
  const authorName = message?.author?.name ?? 'Unknown'
  const authorAvatar = message?.author?.avatar ?? null

  return (
    <div className="max-w-xl mx-auto my-8 font-sans border border-gray-300 rounded-lg overflow-hidden">
      {/* Modal header */}
      <header className="px-5 py-3 bg-gray-100 border-b border-gray-300">
        <h2 className="text-base font-bold m-0">Message in #{channel?.name ?? ''}</h2>
      </header>

      {/* Message content */}
      <div className="p-5">
        <div className="flex gap-3 mb-4">
          <div className="w-10 h-10 rounded bg-gray-200 flex items-center justify-center font-bold shrink-0">
            {authorAvatar ? authorAvatar.charAt(0).toUpperCase() : authorName.charAt(0)}
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <strong>{authorName}</strong>
              <time className="text-xs text-gray-400">{String(message?.createdAt ?? '')}</time>
            </div>
            <p className="mt-2 text-lg">{message?.body ?? ''}</p>
          </div>
        </div>
      </div>

      {/* Author info */}
      <div className="border-t border-gray-300 p-5 bg-gray-50">
        <h3 className="mt-0 mb-3 text-xs text-gray-500 uppercase">
          About the author
        </h3>
        <div className="flex gap-3 items-center">
          <div className="w-10 h-10 rounded bg-gray-200 flex items-center justify-center font-bold shrink-0">
            {authorAvatar ? authorAvatar.charAt(0).toUpperCase() : authorName.charAt(0)}
          </div>
          <div>
            <strong>{authorName}</strong>
          </div>
        </div>
      </div>
    </div>
  )
}

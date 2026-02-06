import React from 'react'
import type { RouteProps } from '../generated/eggplant.types'

export default function UserProfile({ user, membership }: RouteProps['/user/:userId']) {
  return (
    <div className="max-w-md mx-auto my-8 font-sans">
      {/* Profile header */}
      <div className="flex gap-4 items-center mb-6">
        <div className="w-[72px] h-[72px] rounded-lg bg-gray-200 flex items-center justify-center text-3xl font-bold">
          {user?.avatar ? user.avatar.charAt(0).toUpperCase() : (user?.name ?? '?').charAt(0)}
        </div>
        <div>
          <h1 className="text-2xl font-bold m-0">{user?.name ?? ''}</h1>
          {user?.status && <p className="mt-1 text-gray-500">{user.status}</p>}
        </div>
      </div>

      {/* Channels grouped by workspace (via membership) */}
      {membership.map(m => (
        <div key={m.workspaceId} className="mb-6">
          <h3 className="text-sm text-gray-500">
            <a href={`/workspace/${m.workspaceId}`} className="text-[#3f0e40] no-underline">
              {m.workspace?.name ?? ''}
            </a>
          </h3>
          <ul className="list-none p-0">
            {(m.channel ?? []).map(ch => (
              <li key={ch.id} className="py-1">
                <a href={`/channel/${ch.id}`} className="text-[#1264a3] no-underline">
                  # {ch.name}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

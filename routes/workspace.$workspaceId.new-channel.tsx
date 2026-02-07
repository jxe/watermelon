import { useState } from 'react'
import { mutate, type RouteProps } from '../generated/eggplant.types'

export const mutations = {
  createChannel: mutate('channel', 'create',
    (params, input: { name: string }) => ({
      data: { name: input.name, workspaceId: params.workspaceId },
    })
  ),
}

export default function NewChannel({ workspace }: RouteProps['/workspace/:workspaceId/new-channel']) {
  const [name, setName] = useState('')

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const a = document.createElement('a')
          a.href = '?modal='
          a.click()
        }
      }}
    >
      <div className="bg-white rounded-lg shadow-xl w-[480px] relative">
        <a
          href="?modal="
          className="absolute top-3 right-3 text-gray-400 hover:text-gray-700 text-xl leading-none no-underline"
        >
          &times;
        </a>
        <div className="p-6">
          <h2 className="text-xl font-bold mb-4">
            Create a channel{workspace?.name ? ` in ${workspace.name}` : ''}
          </h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const trimmed = name.trim()
              if (!trimmed) return
              await mutations.createChannel({ name: trimmed })
              const a = document.createElement('a')
              a.href = '?modal='
              a.click()
            }}
            className="space-y-4"
          >
            <div>
              <label htmlFor="channel-name" className="block text-sm font-medium text-gray-700 mb-1">
                Channel name
              </label>
              <input
                id="channel-name"
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="e.g. general"
                className="w-full border border-gray-300 rounded px-3 py-2 text-sm"
                required
              />
            </div>
            <button
              type="submit"
              className="w-full bg-[#3f0e40] text-white py-3 px-6 rounded font-semibold hover:bg-[#5b2160] cursor-pointer"
            >
              Create Channel
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}

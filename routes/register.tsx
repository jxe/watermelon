import { useState } from 'react'
import { mutate, type RouteProps } from '../generated/watermelon.types'

export const mutations = {
  createUser: mutate('user', 'create',
    (_params, input: { name: string }) => ({
      data: { name: input.name },
    })
  ),
  joinWorkspace: mutate('membership', 'create',
    (_params, input: { userId: string; workspaceId: string }) => ({
      data: { userId: input.userId, workspaceId: input.workspaceId },
    })
  ),
}

export default function Register({ workspace }: RouteProps['/register']) {
  const [name, setName] = useState('')

  return (
    <div className="min-h-screen bg-[#3f0e40] flex items-center justify-center">
      <div className="bg-white rounded-lg shadow-xl p-10 max-w-md w-full">
        <h1 className="text-2xl font-bold mb-1">Create your account</h1>
        <p className="text-gray-500 mb-6">Join a workspace and start collaborating.</p>

        <form
          onSubmit={async (e) => {
            e.preventDefault()
            const trimmed = name.trim()
            if (!trimmed) return
            const user = await mutations.createUser({ name: trimmed })
            localStorage.setItem('currentUserId', user.id)
            if (workspace[0]) {
              await mutations.joinWorkspace({ userId: user.id, workspaceId: workspace[0].id })
              window.location.href = `/workspace/${workspace[0].id}`
            } else {
              window.location.href = '/'
            }
          }}
          className="space-y-4"
        >
          <div>
            <label htmlFor="name" className="block text-sm font-medium text-gray-700 mb-1">
              Display name
            </label>
            <input
              id="name"
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Alice"
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm"
              required
            />
          </div>

          <button
            type="submit"
            className="w-full bg-[#3f0e40] text-white py-3 px-6 rounded font-semibold hover:bg-[#5b2160] cursor-pointer"
          >
            Register
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-gray-500">
          Already have an account?{' '}
          <a href={workspace[0] ? `/workspace/${workspace[0].id}` : '/'} className="text-[#1264a3] no-underline">
            Go to workspace
          </a>
        </p>
      </div>
    </div>
  )
}

import { Router } from 'express'
import { login, logout, me } from './admin.controller.js'
import { requireAdminReadOnly } from './admin.middleware.js'

export const adminRouter = Router()
adminRouter.post('/auth/login', login)
adminRouter.get('/auth/me', requireAdminReadOnly, me)
adminRouter.post('/auth/logout', logout)

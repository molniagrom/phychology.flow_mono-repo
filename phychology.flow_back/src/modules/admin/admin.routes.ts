import { Router } from 'express'
import { login, logout, me, listAccounts } from './admin.controller.js'
import { requireAdmin, requireAdminReadOnly } from './admin.middleware.js'

export const adminRouter = Router()
adminRouter.post('/auth/login', login)
adminRouter.get('/auth/me', requireAdminReadOnly, me)
adminRouter.post('/auth/logout', logout)

adminRouter.get('/accounts', requireAdmin, listAccounts)

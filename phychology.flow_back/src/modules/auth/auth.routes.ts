import { Router } from 'express'
import { login, logout, me, register, requirePsychologist } from './auth.controller.js'

export const authRouter = Router()

authRouter.post('/register', register)
authRouter.post('/login', login)
authRouter.get('/me', requirePsychologist, me)
authRouter.post('/logout', logout)

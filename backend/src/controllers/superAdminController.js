const SuperAdmin = require('../models/SuperAdmin')
const jwt = require('jsonwebtoken')
const { sendSuperAdmin2FAEmail, sendSuperAdminLoginAlertEmail } = require('../utils/sendOtp')
const logger = require('../utils/logger')
const { sendError } = require('../utils/errorCodes')
const {
  getClientIP,
  getLocationFromIP,
  getFounderAuthToken,
  setFounderAuthToken,
  clearFounderAuthToken,
} = require('../utils/authHelpers')
const { getJwtSecret } = require('../utils/jwtSecret')

// Middleware to verify SuperAdmin token (httpOnly cookie or Bearer)
const verifySuperAdminToken = async (req, res, next) => {
  try {
    const token = getFounderAuthToken(req)
    
    if (!token) {
      return res.status(401).json({ message: 'Access denied. No token provided.' })
    }
    
    const decoded = jwt.verify(token, getJwtSecret())
    const superAdmin = await SuperAdmin.findById(decoded.id).select('-password')
    
    if (!superAdmin || !superAdmin.isActive) {
      return res.status(401).json({ message: 'Invalid token or inactive account.' })
    }
    
    // Ensure permissions object exists with defaults if missing
    if (!superAdmin.permissions || typeof superAdmin.permissions !== 'object') {
      logger.warn(`SuperAdmin ${superAdmin._id} missing permissions object, initializing defaults`)
      superAdmin.permissions = {
        canManageUsers: true,
        canManageContent: true,
        canManageReports: true,
        canManageModerators: true,
        canViewLogs: true,
        canManageSettings: true,
        canViewAnalytics: true
      }
      // Save to database in background (don't await to avoid blocking)
      superAdmin.save().catch(err => {
        logger.error('Failed to save initialized permissions:', err)
      })
    }
    
    req.superAdmin = superAdmin
    next()
  } catch (error) {
    // Provide specific responses for token errors and avoid noisy logs
    if (error.name === 'TokenExpiredError') {
      logger.warn('SuperAdmin token expired')
      return res.status(401).json({ message: 'Token expired' })
    }
    if (error.name === 'JsonWebTokenError') {
      logger.warn('SuperAdmin token invalid')
      return res.status(401).json({ message: 'Invalid token' })
    }
    logger.error('SuperAdmin token verification error:', error)
    return res.status(500).json({ message: 'Error verifying token' })
  }
}

// Middleware to check specific permissions
const checkPermission = (permissionName) => {
  return (req, res, next) => {
    try {
      // Ensure superAdmin exists
      if (!req.superAdmin) {
        logger.error('Permission check failed: req.superAdmin is missing')
        return sendError(res, 'AUTH_1001', 'Authentication required.', { required: permissionName })
      }
      
      // Founders have all permissions
      if (req.superAdmin.role === 'founder') {
        return next()
      }
      
      // Ensure permissions object exists
      if (!req.superAdmin.permissions || typeof req.superAdmin.permissions !== 'object') {
        logger.warn(`SuperAdmin ${req.superAdmin._id} missing permissions object in checkPermission`)
        return sendError(res, 'BIZ_7002', 'Access denied. Permissions not configured.', { 
          required: permissionName 
        })
      }
      
      // Check specific permission
      const hasPermission = req.superAdmin.permissions[permissionName] === true
      
      if (!hasPermission) {
        logger.warn(`SuperAdmin ${req.superAdmin._id} (role: ${req.superAdmin.role}) denied access to ${permissionName}`)
        return sendError(res, 'BIZ_7002', 'Access denied. Insufficient permissions.', { 
          required: permissionName,
          role: req.superAdmin.role
        })
      }
      
      next()
    } catch (error) {
      logger.error('Permission check error:', error)
      return sendError(res, 'SRV_6001', 'Permission check failed.')
    }
  }
}

// Login SuperAdmin
const loginSuperAdmin = async (req, res) => {
  try {
    const { email, password } = req.body
    const ipAddress = getClientIP(req)
    const userAgent = req.get('User-Agent')
    
    // Validate input
    if (!email || !password) {
      return sendError(res, 'VAL_2001', 'Email and password are required')
    }
    
    // Find SuperAdmin
    const superAdmin = await SuperAdmin.findByEmail(email)
    
    if (!superAdmin) {
      await logFailedAttempt(email, ipAddress, userAgent, 'Login attempt with non-existent email')
      return sendError(res, 'AUTH_1001', 'Invalid email or password')
    }
    
    // Check if account is locked
    if (superAdmin.isLocked) {
      await superAdmin.logSecurityEvent('login_attempt', 'Account locked due to too many failed attempts', ipAddress, userAgent, false)
      return sendError(res, 'AUTH_1008', 'Account is temporarily locked due to too many failed login attempts')
    }
    
    // Verify password
    const isPasswordValid = await superAdmin.comparePassword(password)
    
    if (!isPasswordValid) {
      await superAdmin.incLoginAttempts()
      await superAdmin.logSecurityEvent('login_attempt', 'Invalid password', ipAddress, userAgent, false)
      return sendError(res, 'AUTH_1001', 'Invalid email or password')
    }
    
    // ALWAYS require 2FA for SuperAdmin login (mandatory security)
    // Generate OTP and send email
    const { otp, expiresAt } = superAdmin.generateOTP()
    
    // Save the tempAuth object to database
    await superAdmin.save()
    
    try {
      await sendSuperAdmin2FAEmail(
        superAdmin.email, 
        otp, 
        superAdmin.profile.firstName || 'SuperAdmin'
      )
      
      // Generate temporary token for 2FA verification
      const tempToken = superAdmin.generateTempToken()
      
      await superAdmin.logSecurityEvent('2fa_sent', '2FA code sent via email', ipAddress, userAgent, true)
      
      // Return response in format expected by frontend
      return res.json({
        message: '2FA code sent to your email',
        requires2FA: true,
        token: tempToken,
        expiresAt: expiresAt
      })
    } catch (emailError) {
      logger.error('Failed to send 2FA email:', emailError)
      await superAdmin.logSecurityEvent('2fa_email_failed', 'Failed to send 2FA email', ipAddress, userAgent, false)
      return sendError(res, 'SRV_6001', 'Failed to send 2FA code. Please try again.')
    }
    
  } catch (error) {
    logger.error('SuperAdmin login error:', error)
    return sendError(res, 'SRV_6001', 'Internal server error')
  }
}

// Verify token
const verifyToken = async (req, res) => {
  try {
    res.json({
      message: 'Token is valid',
      user: {
        id: req.superAdmin._id,
        email: req.superAdmin.email,
        role: req.superAdmin.role,
        organization: req.superAdmin.organization,
        permissions: req.superAdmin.permissions,
        profile: req.superAdmin.profile,
        lastLogin: req.superAdmin.lastLogin
      }
    })
  } catch (error) {
    logger.error('Token verification error:', error)
    return sendError(res, 'SRV_6001', 'Internal server error')
  }
}

// Create SuperAdmin (for initial setup)
const createSuperAdmin = async (req, res) => {
  try {
    const { email, password, organization } = req.body
    
    // Validate input
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' })
    }
    
    // Check if SuperAdmin already exists
    const existingSuperAdmin = await SuperAdmin.findByEmail(email)
    if (existingSuperAdmin) {
      return res.status(409).json({ message: 'SuperAdmin with this email already exists' })
    }
    
    // Create SuperAdmin
    const superAdmin = await SuperAdmin.createFounder(email, password, organization)
    
    // Log creation
    await superAdmin.logSecurityEvent('account_created', 'SuperAdmin account created', req.ip, req.get('User-Agent'), true)
    
    res.status(201).json({
      message: 'SuperAdmin created successfully',
      user: {
        id: superAdmin._id,
        email: superAdmin.email,
        role: superAdmin.role,
        organization: superAdmin.organization
      }
    })
    
  } catch (error) {
    logger.error('Create SuperAdmin error:', error)
    return sendError(res, 'SRV_6001', 'Internal server error')
  }
}

// Get security logs
const getSecurityLogs = async (req, res) => {
  try {
    const { page = 1, limit = 50, action } = req.query
    const skip = (page - 1) * limit
    
    const superAdmin = await SuperAdmin.findById(req.superAdmin._id)
      .select('securityLogs')
      .lean()
    
    if (!superAdmin) {
      return res.status(404).json({ message: 'SuperAdmin not found' })
    }
    
    let logs = superAdmin.securityLogs
    
    // Filter by action if provided
    if (action) {
      logs = logs.filter(log => log.action.includes(action))
    }
    
    // Sort by timestamp (newest first)
    logs.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
    
    // Paginate
    const total = logs.length
    const paginatedLogs = logs.slice(skip, skip + parseInt(limit))
    
    res.json({
      logs: paginatedLogs,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / limit)
      }
    })
    
  } catch (error) {
    logger.error('Get security logs error:', error)
    return sendError(res, 'SRV_6001', 'Internal server error')
  }
}

// Change password
const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body
    
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Current password and new password are required' })
    }
    
    if (newPassword.length < 8) {
      return res.status(400).json({ message: 'New password must be at least 8 characters long' })
    }
    
    const superAdmin = await SuperAdmin.findById(req.superAdmin._id)
    
    // Verify current password
    const isCurrentPasswordValid = await superAdmin.comparePassword(currentPassword)
    if (!isCurrentPasswordValid) {
      await superAdmin.logSecurityEvent('password_change_attempt', 'Invalid current password', req.ip, req.get('User-Agent'), false)
      return res.status(401).json({ message: 'Current password is incorrect' })
    }
    
    // Update password
    superAdmin.password = newPassword
    await superAdmin.save()
    
    // Log the event after save is complete
    await superAdmin.logSecurityEvent('password_changed', 'Password changed successfully', req.ip, req.get('User-Agent'), true)
    
    res.json({ message: 'Password changed successfully' })
    
  } catch (error) {
    logger.error('Change password error:', error)
    return sendError(res, 'SRV_6001', 'Internal server error')
  }
}

// Update profile
const updateProfile = async (req, res) => {
  try {
    const { firstName, lastName, phone, timezone } = req.body
    
    const superAdmin = await SuperAdmin.findById(req.superAdmin._id)
    
    if (firstName) superAdmin.profile.firstName = firstName
    if (lastName) superAdmin.profile.lastName = lastName
    if (phone) superAdmin.profile.phone = phone
    if (timezone) superAdmin.profile.timezone = timezone
    
    // Handle avatar upload
    if (req.file) {
      try {
        const { buildMediaKey, uploadObject, deleteObject } = require('../services/storage')
        const { generateSignedUrl } = require('../services/mediaService')
        
        // Delete old avatar if it exists
        if (superAdmin.profile.avatar) {
          try {
            // Try to extract storage key from URL
            const oldKey = superAdmin.profile.avatarStorageKey || superAdmin.profile.avatar.split('/').pop()
            if (oldKey) {
              await deleteObject(oldKey).catch(err => {
                logger.debug('Failed to delete old avatar:', err)
              })
            }
          } catch (deleteError) {
            logger.warn('Error deleting old avatar:', deleteError)
          }
        }
        
        // Upload new avatar to storage
        const extension = req.file.originalname.split('.').pop() || 'jpg'
        const avatarStorageKey = buildMediaKey({
          type: 'superadmin',
          userId: superAdmin._id.toString(),
          filename: req.file.originalname,
          extension
        })
        
        await uploadObject(req.file.buffer, avatarStorageKey, req.file.mimetype)
        logger.info('SuperAdmin avatar uploaded successfully:', { avatarStorageKey })
        
        // Generate signed URL for response
        const avatarUrl = await generateSignedUrl(avatarStorageKey, 'PROFILE')
        
        // Save avatar URL and storage key
        superAdmin.profile.avatar = avatarUrl
        superAdmin.profile.avatarStorageKey = avatarStorageKey
      } catch (uploadError) {
        logger.error('Avatar upload error:', uploadError)
        return sendError(res, 'FILE_4004', uploadError.message || 'Error uploading avatar')
      }
    }
    
    await superAdmin.save()
    
    await superAdmin.logSecurityEvent('profile_updated', 'Profile information updated', req.ip, req.get('User-Agent'), true)
    
    res.json({
      success: true,
      message: 'Profile updated successfully',
      user: {
        id: superAdmin._id,
        email: superAdmin.email,
        role: superAdmin.role,
        organization: superAdmin.organization,
        permissions: superAdmin.permissions,
        profile: superAdmin.profile
      }
    })
    
  } catch (error) {
    logger.error('Update profile error:', error)
    return sendError(res, 'SRV_6001', 'Internal server error')
  }
}

// Logout
const logout = async (req, res) => {
  try {
    await req.superAdmin.logSecurityEvent('logout', 'User logged out', req.ip, req.get('User-Agent'), true)
    clearFounderAuthToken(res, req)
    res.json({ message: 'Logged out successfully' })
  } catch (error) {
    logger.error('Logout error:', error)
    clearFounderAuthToken(res, req)
    return sendError(res, 'SRV_6001', 'Internal server error')
  }
}

// Helper function to log failed attempts
const logFailedAttempt = async (_email, _ipAddress, _userAgent, _details) => {
  try {
    // Log to a general security collection or file
  } catch (error) {
    logger.error('Failed to log security event:', error)
  }
}

// Verify 2FA code
const verify2FA = async (req, res) => {
  try {
    const { token, code } = req.body
    const ipAddress = getClientIP(req)
    const userAgent = req.get('User-Agent')
    
    // Validate input
    if (!token || !code) {
      return res.status(400).json({ message: 'Token and code are required' })
    }
    
    // Verify temporary token
    let decoded
    try {
      decoded = jwt.verify(token, getJwtSecret())
    } catch (error) {
      return sendError(res, 'AUTH_1003', 'Invalid or expired temporary token. Please try logging in again.')
    }
    
    if (!decoded.temp) {
      return sendError(res, 'AUTH_1002', 'Invalid token type. Please try logging in again.')
    }
    
    // Find SuperAdmin - explicitly select tempAuth field
    const superAdmin = await SuperAdmin.findById(decoded.id).select('+tempAuth')
    if (!superAdmin) {
      return sendError(res, 'AUTH_1002', 'Invalid token. Please try logging in again.')
    }
    
    // Verify OTP
    const otpResult = superAdmin.verifyOTP(code)
    
    if (!otpResult.valid) {
      await superAdmin.logSecurityEvent('2fa_failed', `2FA verification failed: ${otpResult.message}`, ipAddress, userAgent, false)
      return sendError(res, 'AUTH_1004', otpResult.message)
    }
    
    // Complete login - call sequentially to avoid parallel save error
    await superAdmin.resetLoginAttempts()
    await superAdmin.logSecurityEvent('2fa_success', '2FA verification successful', ipAddress, userAgent, true)
    
    // Generate final token — store in httpOnly cookie (not returned to JS)
    const finalToken = superAdmin.generateAuthToken()
    setFounderAuthToken(res, finalToken, req)
    
    // Send login alert email
    try {
      // Extract device info from user agent (show full user agent for better identification)
      let device = 'Unknown Device';
      if (userAgent) {
        // Try to extract browser/OS info from user agent
        const ua = userAgent.toLowerCase();
        let browser = 'Unknown Browser';
        let os = 'Unknown OS';
        
        // Detect browser
        if (ua.includes('chrome') && !ua.includes('edg')) browser = 'Chrome';
        else if (ua.includes('firefox')) browser = 'Firefox';
        else if (ua.includes('safari') && !ua.includes('chrome')) browser = 'Safari';
        else if (ua.includes('edg')) browser = 'Edge';
        else if (ua.includes('opera')) browser = 'Opera';
        
        // Detect OS
        if (ua.includes('windows')) os = 'Windows';
        else if (ua.includes('mac')) os = 'macOS';
        else if (ua.includes('linux')) os = 'Linux';
        else if (ua.includes('android')) os = 'Android';
        else if (ua.includes('iphone') || ua.includes('ipad')) os = 'iOS';
        
        device = `${browser} on ${os}`;
      }
      
      // Get real location from IP address
      const location = await getLocationFromIP(ipAddress)
      
      await sendSuperAdminLoginAlertEmail(
        superAdmin.email,
        superAdmin.profile.firstName || 'SuperAdmin',
        device,
        location,
        ipAddress
      )
      
      await superAdmin.logSecurityEvent('login_alert_sent', 'Login alert email sent', ipAddress, userAgent, true)
    } catch (emailError) {
      logger.error('Failed to send SuperAdmin login alert email:', emailError)
      await superAdmin.logSecurityEvent('login_alert_failed', 'Failed to send login alert email', ipAddress, userAgent, false)
      // Don't fail the login if email fails
    }
    
    res.json({
      message: '2FA verification successful',
      user: {
        id: superAdmin._id,
        email: superAdmin.email,
        role: superAdmin.role,
        organization: superAdmin.organization,
        permissions: superAdmin.permissions,
        profile: superAdmin.profile,
        lastLogin: superAdmin.lastLogin
      }
    })
    
  } catch (error) {
    logger.error('2FA verification error:', error)
    return sendError(res, 'SRV_6001', 'Internal server error')
  }
}

// Resend 2FA code
const resend2FA = async (req, res) => {
  try {
    const { token } = req.body
    const ipAddress = getClientIP(req)
    const userAgent = req.get('User-Agent')
    
    // Validate input
    if (!token) {
      return res.status(400).json({ message: 'Token is required' })
    }
    
    // Verify temporary token
    let decoded
    try {
      decoded = jwt.verify(token, getJwtSecret())
    } catch (error) {
      return res.status(401).json({ message: 'Invalid or expired token' })
    }
    
    if (!decoded.temp) {
      return res.status(401).json({ message: 'Invalid token type' })
    }
    
    // Find SuperAdmin
    const superAdmin = await SuperAdmin.findById(decoded.id)
    if (!superAdmin) {
      return res.status(401).json({ message: 'Invalid token' })
    }
    
    // Generate new OTP and send email
    const { otp, expiresAt } = superAdmin.generateOTP()
    
    // Save the tempAuth object to database
    await superAdmin.save()
    
    try {
      await sendSuperAdmin2FAEmail(
        superAdmin.email, 
        otp, 
        superAdmin.profile.firstName || 'SuperAdmin'
      )
      
      await superAdmin.logSecurityEvent('2fa_resend', '2FA code resent', ipAddress, userAgent, true)
      
      res.json({
        message: '2FA code resent to your email',
        expiresAt: expiresAt
      })
    } catch (emailError) {
      logger.error('Failed to resend 2FA email:', emailError)
      await superAdmin.logSecurityEvent('2fa_resend_failed', 'Failed to resend 2FA email', ipAddress, userAgent, false)
      return sendError(res, 'SRV_6001', 'Failed to resend 2FA code. Please try again.')
    }
    
  } catch (error) {
    logger.error('Resend 2FA error:', error)
    return sendError(res, 'SRV_6001', 'Internal server error')
  }
}

module.exports = {
  verifySuperAdminToken,
  checkPermission,
  loginSuperAdmin,
  verify2FA,
  resend2FA,
  verifyToken,
  createSuperAdmin,
  getSecurityLogs,
  changePassword,
  updateProfile,
  logout
}

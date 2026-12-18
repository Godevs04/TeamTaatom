const { validationResult } = require('express-validator');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const User = require('../models/User');
const { sendOTPEmail, sendWelcomeEmail, sendForgotPasswordMail, sendPasswordResetConfirmationEmail, sendLoginNotificationEmail } = require('../utils/sendOtp');
const logger = require('../utils/logger');
const { setAuthToken, clearAuthToken, resolveLoginContext } = require('../utils/authHelpers');
const { sendError, sendSuccess } = require('../utils/errorCodes');
const { generateSignedUrl, resolveProfileImages } = require('../services/mediaService');
const { getUserFollowCounts } = require('../utils/followCounts');
const { TAATOM_OFFICIAL_USER_ID, TAATOM_OFFICIAL_USER } = require('../constants/taatomOfficial');
const { normalizeAuthEmail, normalizeAuthUsername } = require('../utils/authEmail');
const { revokeRequestSession: revokeBetterAuthSession } = require('../modules/better-auth/auth.service');

const sendSignupOtp = async (email, otp, fullName) => {
  try {
    await sendOTPEmail(email, otp, fullName);
    return true;
  } catch (error) {
    logger.error('Signup OTP email failed:', error);
    return false;
  }
};

// Google OAuth client
const googleClient = new OAuth2Client(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_REDIRECT_URI
);

// Generate JWT token
const generateToken = (userId) => {
  return jwt.sign({ userId }, process.env.JWT_SECRET, {
    expiresIn: '30d'
  });
};

// @desc    Register user
// @route   POST /auth/signup
// @access  Public
const signup = async (req, res) => {
  try {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return sendError(res, 'VAL_2001', 'Validation failed', { validationErrors: errors.array() });
    }

    const fullName = req.body.fullName;
    const username = normalizeAuthUsername(req.body.username);
    const email = normalizeAuthEmail(req.body.email);
    const { password, termsAccepted } = req.body;

    if (termsAccepted !== true && termsAccepted !== 'true') {
      return sendError(res, 'VAL_2001', 'You must accept the Terms & Conditions to create an account');
    }

    // Email match first. Never treat a username-only hit as "same pending signup":
    // that used to resend OTP onto a different unverified account while the client
    // navigated to verify with the new email, which then 404'd.
    const existingByEmail = await User.findOne({ email });
    if (existingByEmail) {
      if (existingByEmail.isVerified) {
        return sendError(res, 'RES_3003', 'An account with this email already exists and is verified');
      }

      if (username && username !== existingByEmail.username) {
        const usernameOwner = await User.findOne({ username });
        if (usernameOwner && String(usernameOwner._id) !== String(existingByEmail._id)) {
          return sendError(res, 'RES_3004', 'Username already exists');
        }
        existingByEmail.username = username;
      }
      if (fullName) existingByEmail.fullName = fullName;
      if (password) existingByEmail.password = password;

      const otp = existingByEmail.generateOTP();
      await existingByEmail.save();
      const emailed = await sendSignupOtp(existingByEmail.email, otp, existingByEmail.fullName || fullName);

      return res.status(200).json({
        message: emailed
          ? 'Account exists but not verified. New OTP sent to your email'
          : 'Account exists but not verified. We could not send the email just now. Please tap Resend OTP.',
        email: existingByEmail.email
      });
    }

    const existingByUsername = await User.findOne({ username });
    if (existingByUsername) {
      return sendError(res, 'RES_3004', 'Username already exists');
    }

    // Create new user (Apple Guideline 1.2 - store Terms acceptance)
    const user = new User({
      fullName,
      username,
      email,
      password,
      termsAcceptedAt: new Date()
    });

    // Generate OTP
    const otp = user.generateOTP();
    await user.save();

    const emailed = await sendSignupOtp(email, otp, fullName);

    return sendSuccess(
      res,
      201,
      emailed
        ? 'Signup successful, please verify OTP sent to your email'
        : 'Account created. We could not send the verification email just now. Please tap Resend OTP.',
      { email }
    );

  } catch (error) {
    if (error?.code === 11000) {
      const key = error.keyPattern || {};
      if (key.username) {
        return sendError(res, 'RES_3004', 'Username already exists');
      }
      return sendError(res, 'RES_3003', 'An account with this email already exists. Please sign in or use a different email.');
    }
    logger.error('Signup error:', error);
    return sendError(res, 'SRV_6001', 'Error creating account');
  }
};

// @desc    Verify OTP
// @route   POST /auth/verify-otp
// @access  Public
const verifyOTP = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    const email = normalizeAuthEmail(req.body.email);
    const otp = String(req.body.otp || '').trim();

    // Find user
    const user = await User.findOne({ email });
    if (!user) {
      return sendError(res, 'RES_3001', 'No account found with this email. Please sign up again.');
    }

    // Check if already verified
    if (user.isVerified) {
      return sendError(res, 'VAL_2001', 'This account is already verified. Please sign in.');
    }

    // Verify OTP
    if (!user.verifyOTP(otp)) {
      return sendError(res, 'VAL_2001', 'The OTP is invalid or has expired');
    }

    // Update user as verified and clear OTP
    user.isVerified = true;
    user.clearOTP();
    await user.save();

    // Send welcome email (don't await to avoid delays)
    sendWelcomeEmail(email, user.fullName).catch(err => 
      logger.error('Welcome email failed:', err)
    );

    res.status(200).json({
      message: 'OTP verified successfully. You can now sign in.',
      email: email
    });

  } catch (error) {
    logger.error('OTP verification error:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: 'Error verifying OTP'
    });
  }
};

// @desc    Resend OTP
// @route   POST /auth/resend-otp
// @access  Public
const resendOTP = async (req, res) => {
  try {
    const email = normalizeAuthEmail(req.body.email);

    if (!email) {
      return sendError(res, 'VAL_2001', 'Email is required to resend OTP');
    }

    const user = await User.findOne({ email });
    if (!user) {
      return sendError(res, 'RES_3001', 'No account found with this email. Please sign up again.');
    }

    if (user.isVerified) {
      return sendError(res, 'VAL_2001', 'This account is already verified. Please sign in.');
    }

    // Generate new OTP
    const otp = user.generateOTP();
    await user.save();

    const emailed = await sendSignupOtp(user.email, otp, user.fullName);
    if (!emailed) {
      return sendError(res, 'SRV_6003', 'Could not send the verification email. Please try again.');
    }

    res.status(200).json({
      message: 'New OTP sent to your email',
      email: user.email
    });

  } catch (error) {
    logger.error('Resend OTP error:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: 'Error resending OTP'
    });
  }
};

// @desc    Authenticate user & get token
// @route   POST /auth/signin
// @access  Public
const signin = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    const { email, password } = req.body;

    // Find user by email or username
    // Check if input is email format or username format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const isEmail = emailRegex.test(email.toLowerCase());
    
    let user;
    if (isEmail) {
      // Try to find by email first
      user = await User.findOne({ email: email.toLowerCase() });
    } else {
      // Try to find by username (already lowercase in validation)
      user = await User.findOne({ username: email.toLowerCase() });
    }
    
    // If not found with first method, try the other as fallback
    if (!user) {
      if (isEmail) {
        // Already tried email, try username
        user = await User.findOne({ username: email.toLowerCase() });
      } else {
        // Already tried username, try email
        user = await User.findOne({ email: email.toLowerCase() });
      }
    }
    
    if (!user) {
      return sendError(res, 'AUTH_1004', 'Invalid email or password');
    }

    // Check if verified
    if (!user.isVerified) {
      return sendError(res, 'AUTH_1005', 'Please verify your account with the OTP sent to your email');
    }

    // Check password
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return sendError(res, 'AUTH_1004', 'Invalid email or password');
    }

    // Update last login
    user.lastLogin = new Date();
    await user.save();

    // Generate token
    const token = generateToken(user._id);

    // Set token based on platform (cookie for web, response body for mobile)
    const tokenResponse = setAuthToken(res, token, req);
    
    // Log only important info (not on every request)
    if (process.env.NODE_ENV === 'development' && Object.keys(tokenResponse).length > 0) {
      logger.debug('Signin - Token returned in response (cross-origin fallback)');
    }

    // Fire-and-forget login notification email (geo lookup + send happens after response)
    (async () => {
      try {
        const { device, location } = await resolveLoginContext(req);
        await sendLoginNotificationEmail(user.email, user.fullName, device, location);
      } catch (err) {
        logger.error('Login notification email failed:', err);
      }
    })();

    return sendSuccess(res, 200, 'Sign in successful', {
      ...tokenResponse, // Only includes token for mobile
      user: await user.getPublicProfile()
    });

  } catch (error) {
    logger.error('Signin error:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: 'Error signing in'
    });
  }
};

// @desc    Get current user
// @route   GET /auth/me
// @access  Private
const getMe = async (req, res) => {
  try {
    const Follow = require('../models/Follow');
    const [user, followingDocs] = await Promise.all([
      User.findById(req.user._id)
        .select('username fullName bio email profilePic profilePicStorageKey totalLikes followersCount followingCount isVerified createdAt lastLogin interests languagesKnown nationality currentLocation profileOnboardingVersion profileImages')
        .lean(),
      Follow.find({ follower: req.user._id }).select('following').lean()
    ]);

    if (!user) {
      return res.status(404).json({ error: 'User not found', message: 'User does not exist' });
    }

    // Resolve profile picture URL (same logic as getProfile) so homepage/sidebar get a working image
    let profilePicUrl = null;
    const isTaatomOfficial = user._id.toString() === TAATOM_OFFICIAL_USER_ID;
    if (isTaatomOfficial) {
      profilePicUrl = TAATOM_OFFICIAL_USER.profilePic;
    } else if (user.profilePicStorageKey) {
      try {
        profilePicUrl = await generateSignedUrl(user.profilePicStorageKey, 'PROFILE');
      } catch (err) {
        logger.warn('getMe: failed to generate profile pic URL', { userId: user._id, error: err.message });
        profilePicUrl = user.profilePic || null;
      }
    } else if (user.profilePic) {
      profilePicUrl = user.profilePic;
    }

    const followingIds = followingDocs.map(f => f.following.toString());
    const { followersCount, followingCount } = await getUserFollowCounts(req.user._id, { syncCache: true });

    const publicProfile = {
      _id: user._id,
      username: user.username,
      fullName: user.fullName,
      bio: user.bio,
      email: user.email,
      profilePic: profilePicUrl,
      followers: followersCount,
      following: followingCount,
      followingIds: followingIds,
      totalLikes: Math.max(0, user.totalLikes ?? 0),
      isVerified: user.isVerified,
      createdAt: user.createdAt,
      lastLogin: user.lastLogin,
      interests: user.interests ?? [],
      languagesKnown: user.languagesKnown ?? [],
      nationality: user.nationality ?? '',
      currentLocation: user.currentLocation ?? '',
      profileOnboardingVersion: user.profileOnboardingVersion ?? 0,
      profileImages: await resolveProfileImages(user),
    };

    res.status(200).json({
      user: publicProfile
    });
  } catch (error) {
    logger.error('Get me error:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: 'Error fetching user data'
    });
  }
};

// @desc    Google OAuth sign-in
// @route   POST /auth/google
// @access  Public
const googleSignIn = async (req, res) => {
  try {
    const { code, redirectUri } = req.body;

    if (!code || !redirectUri) {
      return res.status(400).json({
        error: 'Missing parameters',
        message: 'Authorization code and redirect URI are required'
      });
    }

    // Exchange authorization code for tokens
    const { tokens } = await googleClient.getToken({
      code,
      redirect_uri: process.env.GOOGLE_REDIRECT_URI,
    });

    // Verify the ID token
    const ticket = await googleClient.verifyIdToken({
      idToken: tokens.id_token,
      audience: process.env.GOOGLE_CLIENT_ID,
    });

    const payload = ticket.getPayload();
    if (!payload) {
      return res.status(400).json({
        error: 'Invalid token',
        message: 'Failed to verify Google ID token'
      });
    }

    const { sub: googleId, name, picture } = payload;
    const email = normalizeAuthEmail(payload.email);

    // Check if user already exists
    let user = await User.findOne({ email });

    if (user) {
      // User exists, update Google ID if not set
      if (!user.googleId) {
        user.googleId = googleId;
        await user.save();
      }
    } else {
      // Create new user
      user = new User({
        fullName: name || 'Google User',
        email,
        googleId,
        profilePic: picture || '',
        isVerified: true, // Google accounts are pre-verified
        password: 'google_oauth_placeholder', // Placeholder password for Google users
      });
      await user.save();

      // Send welcome email (don't await to avoid delays)
      sendWelcomeEmail(email, user.fullName).catch(err => 
        logger.error('Welcome email failed:', err)
      );
    }

    // Update last login
    user.lastLogin = new Date();
    await user.save();

    // Generate JWT token
    const token = generateToken(user._id);

    // Set token based on platform (cookie for web, response body for mobile)
    const tokenResponse = setAuthToken(res, token, req);

    res.status(200).json({
      message: 'Google sign-in successful',
      ...tokenResponse, // Only includes token for mobile
      user: await user.getPublicProfile()
    });

  } catch (error) {
    logger.error('Google sign-in error:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: 'Error processing Google sign-in'
    });
  }
};

// @desc    Forgot password
// @route   POST /auth/forgot-password
// @access  Public
const forgotPassword = async (req, res) => {
  try {
    logger.debug('Forgot password request received');
    
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({
        error: 'Email required',
        message: 'Email is required to reset password'
      });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({
        error: 'User not found',
        message: 'No account found with this email'
      });
    }

    // Generate OTP code for password reset (6-character alphanumeric)
    const resetToken = generateResetToken();
    const resetTokenExpiry = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes
    
    // Save OTP code to both code and resetToken fields for compatibility
    await User.findOneAndUpdate(
      { email },
      { 
        $set: { 
          code: resetToken,
          resetToken: resetToken,
          resetTokenExpiry: resetTokenExpiry 
        }
      },
      { new: true }
    );
    
    // Send OTP code via email (not a link)
    await sendForgotPasswordMail(email, resetToken, user.fullName);

    res.status(200).json({
      message: 'Password reset OTP code has been sent to your email',
      email: email
    });

  } catch (error) {
    logger.error('Forgot password error:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: 'Error processing password reset'
    });
  }
};

const generateResetToken = () => {
  const digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let token = '';
  for (let i = 0; i < 6; i++) {
    token += digits[Math.floor(Math.random() * digits.length)];
  }
  return token;
};
// ...existing code...

// @desc    Reset password using token
// @route   POST /auth/reset-password
// @access  Public
const resetPassword = async (req, res) => {
  try {
    logger.debug('Reset password request received');
    const { email, token, newPassword } = req.body;

    if (!email || !token || !newPassword) {
      return res.status(400).json({
        error: 'Missing parameters',
        message: 'Email, token, and new password are required'
      });
    }

    // Find user by email
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({
        error: 'User not found',
        message: 'No account found with this email'
      });
    }
    
    // Check if token and expiry exist (check both resetToken and code fields)
    const tokenField = user.resetToken || user.code;
    const expiryField = user.resetTokenExpiry;
    
    if (!tokenField || !expiryField) {
      return res.status(400).json({
        error: 'No reset token',
        message: 'No password reset request found for this user'
      });
    }

    // Validate token and expiry
    if (tokenField !== token || expiryField < new Date()) {
      logger.warn('Token mismatch or expired for password reset', { 
        providedToken: token, 
        storedToken: tokenField,
        expiry: expiryField 
      });
      return res.status(400).json({
        error: 'Invalid or expired token',
        message: 'The reset token is invalid or has expired'
      });
    }

    // Update password
    user.email = email;
    user.password = newPassword;
    user.resetToken = undefined;
    user.code = undefined; // Also clear code field if it was used
    user.resetTokenExpiry = undefined;
    await user.save();

    await sendPasswordResetConfirmationEmail(email, user.fullName);

    res.status(200).json({
      message: 'Password reset successful. You can now sign in with your new password.',
      email: email
    });

  } catch (error) {
    logger.error('Reset password error:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: 'Error resetting password'
    });
  }
};

// @desc    Refresh JWT token
// @route   POST /auth/refresh
// @access  Private (requires valid token)
const refreshToken = async (req, res) => {
  try {
    // User is already authenticated via authMiddleware
    const user = req.user;
    
    if (!user) {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'User not authenticated'
      });
    }

    // Generate new token
    const token = generateToken(user._id);

    // Set token based on platform (cookie for web, response body for mobile)
    const tokenResponse = setAuthToken(res, token, req);

    res.status(200).json({
      message: 'Token refreshed successfully',
      ...tokenResponse, // Only includes token for mobile
      user: await user.getPublicProfile()
    });
  } catch (error) {
    logger.error('Refresh token error:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: 'Error refreshing token'
    });
  }
};

// @desc    Logout user
// @route   POST /auth/logout
// @access  Private
const logout = async (req, res) => {
  try {
    // Always clear httpOnly cookie — works even when session/token is already expired
    clearAuthToken(res);
    // Also revoke the Better Auth (Google) session, if this browser has one.
    await revokeBetterAuthSession(req, res);

    return sendSuccess(res, 200, 'Logged out successfully');
  } catch (error) {
    logger.error('Logout error:', error);
    return sendError(res, 'SRV_6001', 'Error logging out');
  }
};

module.exports = {
  signup,
  // Check if username is available
  checkUsernameAvailability: async (req, res) => {
    try {
      const username = (req.query.username || req.params.username || '').toLowerCase().trim();
      
      if (!username) {
        return res.status(400).json({ 
          success: false,
          error: 'Username required', 
          available: false 
        });
      }

      // Validate username format
      if (username.length < 3 || username.length > 20) {
        return res.status(400).json({ 
          success: false,
          error: 'Username must be 3-20 characters', 
          available: false 
        });
      }

      if (!/^[a-z0-9_.]+$/.test(username)) {
        return res.status(400).json({ 
          success: false,
          error: 'Username can only contain lowercase letters, numbers, and underscores', 
          available: false 
        });
      }

      // Check if username exists in database
      const exists = await User.findOne({ username }).select('_id').lean();
      
      return res.status(200).json({ 
        success: true,
        available: !exists 
      });
    } catch (error) {
      logger.error('Check username error:', error);
      return res.status(500).json({ 
        success: false,
        error: 'Internal server error', 
        available: false 
      });
    }
  },
  verifyOTP,
  resendOTP,
  signin,
  getMe,
  googleSignIn,
  forgotPassword,
  resetPassword,
  refreshToken,
  logout
};

// balajisankar0202@gmail.com

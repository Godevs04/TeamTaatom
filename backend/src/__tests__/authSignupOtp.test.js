jest.mock('../models/User');
jest.mock('../utils/sendOtp', () => ({
  sendOTPEmail: jest.fn().mockResolvedValue(true),
  sendWelcomeEmail: jest.fn().mockResolvedValue(true),
  sendForgotPasswordMail: jest.fn(),
  sendPasswordResetConfirmationEmail: jest.fn(),
  sendLoginNotificationEmail: jest.fn(),
}));
jest.mock('../utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  debug: jest.fn(),
}));
jest.mock('../utils/authHelpers', () => ({
  setAuthToken: jest.fn(),
  clearAuthToken: jest.fn(),
  resolveLoginContext: jest.fn(),
}));
jest.mock('../services/mediaService', () => ({
  generateSignedUrl: jest.fn(),
}));
jest.mock('../utils/followCounts', () => ({
  getUserFollowCounts: jest.fn(),
}));
jest.mock('../constants/taatomOfficial', () => ({
  TAATOM_OFFICIAL_USER_ID: '000000000000000000000001',
  TAATOM_OFFICIAL_USER: {},
}));
jest.mock('google-auth-library', () => ({
  OAuth2Client: jest.fn().mockImplementation(() => ({})),
}));

const User = require('../models/User');
const { sendOTPEmail } = require('../utils/sendOtp');
const { signup, verifyOTP, resendOTP } = require('../controllers/authController');

const mockRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

describe('signup / OTP collision', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('does not treat a username-only unverified hit as the same pending signup', async () => {
    User.findOne
      .mockResolvedValueOnce(null) // email lookup
      .mockResolvedValueOnce({
        _id: 'u1',
        email: 'first@gmail.com',
        username: 'gidiyon_19',
        isVerified: false,
      });

    const req = {
      body: {
        fullName: 'Test',
        username: 'gidiyon_19',
        email: 'second@gmail.com',
        password: 'Password1',
        termsAccepted: true,
      },
    };
    const res = mockRes();
    await signup(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(sendOTPEmail).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: expect.objectContaining({ code: 'RES_3004' }),
      })
    );
  });

  it('resends OTP only to the existing unverified email', async () => {
    const existing = {
      _id: 'u2',
      email: 'pending@gmail.com',
      username: 'pending_user',
      fullName: 'Pending',
      isVerified: false,
      generateOTP: jest.fn().mockReturnValue('123456'),
      save: jest.fn().mockResolvedValue(true),
    };
    User.findOne.mockResolvedValueOnce(existing);

    const req = {
      body: {
        fullName: 'Pending',
        username: 'pending_user',
        email: 'Pending@Gmail.com',
        password: 'Password1',
        termsAccepted: true,
      },
    };
    const res = mockRes();
    await signup(req, res);

    expect(sendOTPEmail).toHaveBeenCalledWith('pending@gmail.com', '123456', 'Pending');
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'pending@gmail.com' })
    );
  });

  it('verifyOTP looks up the normalized email', async () => {
    User.findOne.mockResolvedValue(null);
    const req = { body: { email: 'Nobody@Gmail.com', otp: '123456' } };
    const res = mockRes();
    await verifyOTP(req, res);
    expect(User.findOne).toHaveBeenCalledWith({ email: 'nobody@gmail.com' });
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('resendOTP looks up the normalized email', async () => {
    User.findOne.mockResolvedValue(null);
    const req = { body: { email: 'Nobody@Gmail.com' } };
    const res = mockRes();
    await resendOTP(req, res);
    expect(User.findOne).toHaveBeenCalledWith({ email: 'nobody@gmail.com' });
    expect(res.status).toHaveBeenCalledWith(404);
  });
});

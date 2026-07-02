const jwt = require('jsonwebtoken');

function authMiddleware(req, res, next) {
  const authHeader = req.headers['authorization'];
  
  if (!authHeader) {
    return res.status(401).json({ message: 'Authorization header is missing' });
  }

  const token = authHeader.split(' ')[1];
  
  if (!token) {
    return res.status(401).json({ message: 'Token is missing' });
  }

  try {
    const secret = process.env.JWT_SECRET || 'emailflow_super_jwt_secret_key_991823';
    const decoded = jwt.verify(token, secret);
    
    // Bind authenticated user data
    req.user = {
      id: decoded.id,
      email: decoded.email,
      name: decoded.name
    };
    
    next();
  } catch (err) {
    return res.status(403).json({ message: 'Invalid or expired session token' });
  }
}

module.exports = authMiddleware;

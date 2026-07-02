function parseUserAgent(uaString) {
  if (!uaString) {
    return { device: 'desktop', browser: 'unknown' };
  }

  const ua = uaString.toLowerCase();
  let device = 'desktop';
  let browser = 'unknown';

  // 1. Detect Device
  if (ua.includes('ipad') || (ua.includes('android') && !ua.includes('mobile'))) {
    device = 'tablet';
  } else if (ua.includes('iphone') || ua.includes('mobile') || ua.includes('ipod') || ua.includes('android')) {
    device = 'mobile';
  }

  // 2. Detect Browser
  if (ua.includes('edg/')) {
    browser = 'Edge';
  } else if (ua.includes('chrome') || ua.includes('crios')) {
    browser = 'Chrome';
  } else if (ua.includes('firefox') || ua.includes('fxios')) {
    browser = 'Firefox';
  } else if (ua.includes('safari') && !ua.includes('chrome') && !ua.includes('chromium')) {
    browser = 'Safari';
  } else if (ua.includes('opera') || ua.includes('opr/')) {
    browser = 'Opera';
  } else if (ua.includes('msie') || ua.includes('trident/')) {
    browser = 'Internet Explorer';
  }

  return { device, browser };
}

module.exports = parseUserAgent;

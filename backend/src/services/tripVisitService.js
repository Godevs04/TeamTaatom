const TripVisit = require('../models/TripVisit');
const logger = require('../utils/logger');
const {
  VERIFIED_STATUSES,
  MAX_REALISTIC_SPEED_KMH,
  MIN_DISTANCE_FOR_SPEED_CHECK_KM
} = require('../config/tripScoreConfig');
const {
  getOrCreateSupportConversation,
  sendSystemMessage
} = require('./adminSupportChatService');

/**
 * TripVisit Service - TripScore v2
 * 
 * Handles creation and management of TripVisit records derived from posts and shorts.
 * Implements trust level assignment and fraud detection logic.
 */

// Helper functions (imported from profileController or defined here)
const getContinentFromLocation = (address) => {
  if (!address) return 'Unknown';
  
  const addressLower = address.toLowerCase();
  
  if (addressLower.includes('asia') || addressLower.includes('india') || 
      addressLower.includes('china') || addressLower.includes('japan') || 
      addressLower.includes('thailand') || addressLower.includes('singapore') ||
      addressLower.includes('malaysia') || addressLower.includes('indonesia')) {
    return 'ASIA';
  } else if (addressLower.includes('europe') || addressLower.includes('france') || 
             addressLower.includes('germany') || addressLower.includes('italy') || 
             addressLower.includes('spain') || addressLower.includes('uk') ||
             addressLower.includes('england') || addressLower.includes('london')) {
    return 'EUROPE';
  } else if (addressLower.includes('north america') || addressLower.includes('united states') || 
             addressLower.includes('usa') || addressLower.includes('canada') || 
             addressLower.includes('mexico') || addressLower.includes('new york') ||
             addressLower.includes('california') || addressLower.includes('texas')) {
    return 'NORTH AMERICA';
  } else if (addressLower.includes('south america') || addressLower.includes('brazil') || 
             addressLower.includes('argentina') || addressLower.includes('chile') ||
             addressLower.includes('peru') || addressLower.includes('colombia')) {
    return 'SOUTH AMERICA';
  } else if (addressLower.includes('africa') || addressLower.includes('egypt') || 
             addressLower.includes('south africa') || addressLower.includes('nigeria') ||
             addressLower.includes('kenya') || addressLower.includes('morocco')) {
    return 'AFRICA';
  } else if (addressLower.includes('australia') || addressLower.includes('new zealand') || 
             addressLower.includes('fiji') || addressLower.includes('papua') ||
             addressLower.includes('samoa') || addressLower.includes('tonga')) {
    return 'AUSTRALIA';
  } else if (addressLower.includes('antarctica')) {
    return 'ANTARCTICA';
  }
  
  return 'Unknown';
};

const getContinentFromCoordinates = (latitude, longitude) => {
  // Coordinate-based continent detection
  if (latitude >= -10 && latitude <= 80 && longitude >= 25 && longitude <= 180) {
    return 'ASIA';
  } else if (latitude >= 35 && latitude <= 70 && longitude >= -10 && longitude <= 40) {
    return 'EUROPE';
  } else if (latitude >= 5 && latitude <= 85 && longitude >= -170 && longitude <= -50) {
    return 'NORTH AMERICA';
  } else if (latitude >= -60 && latitude <= 15 && longitude >= -85 && longitude <= -30) {
    return 'SOUTH AMERICA';
  } else if (latitude >= -40 && latitude <= 40 && longitude >= -20 && longitude <= 50) {
    return 'AFRICA';
  } else if (latitude >= -50 && latitude <= -10 && longitude >= 110 && longitude <= 180) {
    return 'AUSTRALIA';
  } else if (latitude <= -60) {
    return 'ANTARCTICA';
  }
  
  return 'Unknown';
};

const getCountryFromLocation = (address) => {
  if (!address) return 'Unknown';
  
  const addressLower = address.toLowerCase();
  
  // Extract country from address (simplified - can be enhanced)
  const countryKeywords = {
    'india': 'India',
    'china': 'China',
    'japan': 'Japan',
    'thailand': 'Thailand',
    'singapore': 'Singapore',
    'malaysia': 'Malaysia',
    'indonesia': 'Indonesia',
    'france': 'France',
    'germany': 'Germany',
    'italy': 'Italy',
    'spain': 'Spain',
    'united kingdom': 'United Kingdom',
    'uk': 'United Kingdom',
    'england': 'United Kingdom',
    'united states': 'United States',
    'usa': 'United States',
    'canada': 'Canada',
    'mexico': 'Mexico',
    'brazil': 'Brazil',
    'argentina': 'Argentina',
    'chile': 'Chile',
    'peru': 'Peru',
    'colombia': 'Colombia',
    'australia': 'Australia',
    'new zealand': 'New Zealand',
    'egypt': 'Egypt',
    'south africa': 'South Africa',
    'nigeria': 'Nigeria',
    'kenya': 'Kenya',
    'morocco': 'Morocco'
  };
  
  for (const [keyword, country] of Object.entries(countryKeywords)) {
    if (addressLower.includes(keyword)) {
      return country;
    }
  }
  
  return 'Unknown';
};

const calculateDistance = (lat1, lon1, lat2, lon2) => {
  const R = 6371; // Radius of Earth in kilometers
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distance = R * c; // Distance in km
  return distance;
};

/**
 * Determine source type from post metadata
 * @param {Object} post - Post document
 * @param {Object} metadata - Additional metadata (e.g., from request body)
 * @returns {String} Source type
 */
const determineSource = (post, metadata = {}) => {
  // Check if post has metadata indicating source
  if (metadata.source) {
    return metadata.source;
  }
  
  // Check if post has EXIF data indicating gallery with GPS
  if (metadata.hasExifGps || post.metadata?.exifGps) {
    return 'gallery_exif';
  }
  
  // Check if coordinates are from live GPS (non-zero, recent timestamp)
  if (post.location?.coordinates?.latitude !== 0 && 
      post.location?.coordinates?.longitude !== 0) {
    // If coordinates exist and post was created recently (within 1 hour of upload),
    // likely from in-app camera with live GPS
    const timeDiff = Date.now() - new Date(post.createdAt).getTime();
    if (timeDiff < 3600000 && metadata.fromCamera) { // 1 hour
      return 'taatom_camera_live';
    }
    
    // If coordinates exist but no EXIF metadata provided, check if we have explicit indication
    // If metadata object is empty or hasExifGps is explicitly false, it's gallery without EXIF
    if (metadata.hasExifGps === false || (Object.keys(metadata).length === 0 && !post.metadata?.exifGps)) {
      return 'gallery_no_exif';
    }
    
    // If we have coordinates but no explicit EXIF info, default to gallery_no_exif
    return 'gallery_no_exif';
  }
  
  // Default to manual if no other indicators (no location or zero coordinates)
  return 'manual_only';
};

/**
 * Assign trust level based on source and fraud checks
 * @param {Object} visitData - Visit data including source, coordinates, timestamps
 * @param {Array} userPreviousVisits - Previous trusted visits for this user
 * @returns {String} Trust level
 */
const assignTrustLevel = async (visitData, userPreviousVisits = []) => {
  const { source, lat, lng, takenAt } = visitData;
  
  // High trust: Taatom camera with live GPS
  if (source === 'taatom_camera_live') {
    return 'high';
  }
  
  // Medium trust: Gallery with EXIF GPS (default, can be downgraded)
  if (source === 'gallery_exif') {
    // Check for impossible travel patterns
    if (userPreviousVisits.length > 0 && takenAt) {
      const lastTrustedVisit = userPreviousVisits[userPreviousVisits.length - 1];
      if (lastTrustedVisit.takenAt) {
        const timeDiffHours = Math.abs(new Date(takenAt) - new Date(lastTrustedVisit.takenAt)) / (1000 * 60 * 60);
        const distance = calculateDistance(
          lastTrustedVisit.lat,
          lastTrustedVisit.lng,
          lat,
          lng
        );
        
        // Check for impossible travel using configurable thresholds
        // Commercial flights can do ~900 km/h, so MAX_REALISTIC_SPEED_KMH (1000 km/h) is reasonable
        // But anything faster than this average is suspicious
        const minTimeForDistance = distance / MAX_REALISTIC_SPEED_KMH;
        
        if (timeDiffHours > 0 && timeDiffHours < minTimeForDistance && distance > MIN_DISTANCE_FOR_SPEED_CHECK_KM) {
          logger.warn(`Suspicious travel detected: ${distance.toFixed(0)}km in ${timeDiffHours.toFixed(2)}h (speed: ${(distance / timeDiffHours).toFixed(0)} km/h)`);
          return 'suspicious';
        }
      }
    }
    
    return 'medium';
  }
  
  // Low trust: Gallery without EXIF
  if (source === 'gallery_no_exif') {
    return 'low';
  }
  
  // Unverified: Manual only
  if (source === 'manual_only') {
    return 'unverified';
  }
  
  return 'unverified';
};

/**
 * Get user's previous trusted visits for fraud detection
 * @param {String} userId - User ID
 * @param {Number} limit - Number of recent visits to fetch
 * @returns {Array} Array of previous visits
 */
const getUserPreviousVisits = async (userId, limit = 10) => {
  try {
    // Only fetch verified visits for fraud detection
    // Only TripVisits with verificationStatus in ['auto_verified','approved'] contribute to TripScore.
    // Pending/rejected visits are excluded from scoring.
    return await TripVisit.find({
      user: userId,
      isActive: true,
      verificationStatus: { $in: VERIFIED_STATUSES }
    })
    .sort({ takenAt: -1, uploadedAt: -1 })
    .limit(limit)
    .select('lat lng takenAt uploadedAt trustLevel')
    .lean();
  } catch (error) {
    logger.error('Error fetching user previous visits:', error);
    return [];
  }
};

/**
 * Check if a visit already exists for this location (deduplication)
 * @param {String} userId - User ID
 * @param {Number} lat - Latitude
 * @param {Number} lng - Longitude
 * @param {Number} tolerance - Coordinate tolerance (default 0.01 degrees ≈ 1.1km)
 * @returns {Object|null} Existing visit or null
 */
const findExistingVisit = async (userId, lat, lng, tolerance = 0.01) => {
  try {
    return await TripVisit.findVisitByLocation(userId, lat, lng, tolerance);
  } catch (error) {
    logger.error('Error finding existing visit:', error);
    return null;
  }
};

/**
 * Create a TripVisit from a Post
 * @param {Object} post - Post document
 * @param {Object} metadata - Additional metadata (source, exif data, etc.)
 * @returns {Object|null} Created TripVisit or null if invalid
 */
const createTripVisitFromPost = async (post, metadata = {}) => {
  if (post?._id) {
    const existingForPost = await TripVisit.findOne({ post: post._id });
    if (existingForPost) return existingForPost;
  }
  try {
    // Validate post has location data (address or coordinates)
    // Scenario 5: No location object at all - skip TripVisit creation
    if (!post.location) {
      logger.debug('[TripVisit Debug] Scenario 5: Post has no location object, skipping TripVisit creation');
      return null;
    }
    
    // Extract coordinates - may be 0,0 for manual locations
    let lat = post.location.coordinates?.latitude ?? 0;
    let lng = post.location.coordinates?.longitude ?? 0;
    let address = post.location.address || 'Unknown Location';
    
    // Check if coordinates are valid (not 0,0)
    let hasValidCoords = 
      typeof lat === 'number' &&
      typeof lng === 'number' &&
      !(lat === 0 && lng === 0);
    
    // Check if address is meaningful (not empty and not default "Unknown Location")
    const hasMeaningfulAddress = 
      post.location.address && 
      post.location.address.trim() !== '' && 
      post.location.address.trim() !== 'Unknown Location';
    
    // Scenario 5: Skip TripVisit creation if location was not entered by user
    // This happens when: coordinates are 0,0 AND address is empty/null OR "Unknown Location"
    // This prevents posts/shorts without location from going to admin approval and adding tripscore points
    if (!hasValidCoords && !hasMeaningfulAddress) {
      logger.debug('[TripVisit Debug] Scenario 5: Post has no location entered by user (coordinates 0,0 and address is empty/null/"Unknown Location"), skipping TripVisit creation - no tripscore points, no admin approval');
      return null;
    }
    
    // If we have location object but coordinates are 0,0, treat as manual location (Scenario 3)
    // This will create TripVisit with pending_review status

    // Use detected place data if available (from Google Maps API)
    // This provides accurate city and country information
    // IMPORTANT: Extract detectedPlace coords BEFORE dedup so the check uses the final stored coords
    let city = null;
    let country = 'Unknown';

    if (post.detectedPlace) {
      // Priority: Use detected place data from Google Maps API
      city = post.detectedPlace.city || null;
      country = post.detectedPlace.country || getCountryFromLocation(address);

      logger.debug('[TripVisit] Using detected place data:', {
        postId: post._id?.toString(),
        detectedCity: post.detectedPlace.city,
        detectedCountry: post.detectedPlace.country,
        detectedCountryCode: post.detectedPlace.countryCode,
        detectedStateProvince: post.detectedPlace.stateProvince,
      });

      // If detected place has coordinates, use them (more accurate)
      if (post.detectedPlace.latitude && post.detectedPlace.longitude) {
        const detectedLat = post.detectedPlace.latitude;
        const detectedLng = post.detectedPlace.longitude;
        // Only override if detected place coordinates are valid
        if (detectedLat !== 0 && detectedLng !== 0) {
          lat = detectedLat;
          lng = detectedLng;
          hasValidCoords = true;
        }
      }
    } else {
      // Fallback: Try to extract from address
      country = getCountryFromLocation(address);
    }

    // Geocode if coordinates are still invalid (0,0) but address is meaningful
    if (!hasValidCoords && hasMeaningfulAddress) {
      try {
        const { geocodeAddress } = require('../utils/geocoder');
        const geocoded = await geocodeAddress(address);
        if (geocoded) {
          lat = geocoded.lat;
          lng = geocoded.lng;
          hasValidCoords = true;
          address = geocoded.formattedAddress || address;
          if (geocoded.city) city = geocoded.city;
          if (geocoded.country) country = geocoded.country;
          logger.info(`🎯 Successfully geocoded address "${address}" to (${lat}, ${lng}) during TripVisit creation`);
        }
      } catch (geocodeErr) {
        logger.warn('Failed to geocode manual location on create:', geocodeErr);
      }
    }

    // Dedup intentionally disabled: every uploaded photo creates its own TripVisit
    // and goes through admin review. Two photos at the same location are two
    // independent pending_review visits — admin approves/rejects each one.
    
    // Determine continent
    let continent = getContinentFromLocation(address);
    if (continent === 'Unknown') {
      continent = getContinentFromCoordinates(lat, lng);
    }
    
    // If we have detected place country, use it for continent detection too
    if (post.detectedPlace?.country && continent === 'Unknown') {
      // Try to determine continent from country name
      const countryLower = post.detectedPlace.country.toLowerCase();
      if (countryLower.includes('india') || countryLower.includes('china') || 
          countryLower.includes('japan') || countryLower.includes('thailand') ||
          countryLower.includes('singapore') || countryLower.includes('malaysia') ||
          countryLower.includes('indonesia') || countryLower.includes('korea')) {
        continent = 'ASIA';
      } else if (countryLower.includes('france') || countryLower.includes('germany') ||
                 countryLower.includes('italy') || countryLower.includes('spain') ||
                 countryLower.includes('united kingdom') || countryLower.includes('uk')) {
        continent = 'EUROPE';
      } else if (countryLower.includes('united states') || countryLower.includes('usa') ||
                 countryLower.includes('canada') || countryLower.includes('mexico')) {
        continent = 'NORTH AMERICA';
      } else if (countryLower.includes('brazil') || countryLower.includes('argentina') ||
                 countryLower.includes('chile') || countryLower.includes('peru')) {
        continent = 'SOUTH AMERICA';
      } else if (countryLower.includes('australia') || countryLower.includes('new zealand')) {
        continent = 'AUSTRALIA';
      } else if (countryLower.includes('egypt') || countryLower.includes('south africa') ||
                 countryLower.includes('nigeria') || countryLower.includes('kenya')) {
        continent = 'AFRICA';
      }
    }
    
    // Determine source
    const source = determineSource(post, metadata);
    
    // Get previous visits for fraud detection
    const previousVisits = await getUserPreviousVisits(post.user.toString());
    
    // Assign trust level
    let trustLevel = await assignTrustLevel({
      source,
      lat,
      lng,
      takenAt: metadata.takenAt || post.createdAt,
      uploadedAt: post.createdAt
    }, previousVisits);
    
    // Set verification status based on source and coordinates
    // UPDATED RULE: All content taken from Taatom camera requires admin review
    // - Photos (type === 'photo') from Taatom camera → pending_review
    // - Videos/shorts (type === 'short') from Taatom camera → pending_review
    // - All other scenarios → pending review
    let verificationStatus = 'pending_review';
    let verificationReason = null;
    
    // Priority 1: Check for suspicious patterns (regardless of source)
    if (trustLevel === 'suspicious') {
      verificationStatus = 'pending_review';
      verificationReason = 'suspicious_pattern';
    }
    // Priority 2: Manual location (0,0 coordinates) - always pending review
    else if (!hasValidCoords) {
      verificationStatus = 'pending_review';
      verificationReason = 'manual_location';
      // Override trust level for manual locations
      trustLevel = 'unverified';
    }
    // Priority 3: Content from Taatom camera (photos OR videos/shorts) - requires review
    // Even if taken from user's own camera, it must be reviewed by admin
    else if (source === 'taatom_camera_live') {
      verificationStatus = 'pending_review';
      verificationReason = 'photo_from_camera_requires_review';
    }
    // Priority 4: All other cases go to pending review:
    // - Photos from gallery (source !== 'taatom_camera_live')
    // - Videos/shorts from gallery (source !== 'taatom_camera_live')
    // - Gallery with EXIF GPS
    // - Gallery without EXIF
    // - Manual locations
    else {
      verificationStatus = 'pending_review';
      if (source === 'gallery_exif') {
        verificationReason = 'gallery_exif_requires_review';
      } else if (source === 'gallery_no_exif') {
        verificationReason = 'no_exif';
      } else if (source === 'manual_only') {
        verificationReason = 'manual_location';
      } else {
        verificationReason = 'requires_admin_review';
      }
    }
    
    // [TripVisit Debug] - Temporary debug logs for verification
    logger.info('[TripVisit Debug]', {
      postId: post._id?.toString(),
      userId: post.user?.toString(),
      postType: post.type,
      source,
      trustLevel,
      verificationStatus,
      verificationReason,
      lat,
      lng,
      hasValidCoords,
      fromCamera: metadata.fromCamera,
      hasExifGps: metadata.hasExifGps,
      address: post.location?.address,
      scenario: !hasValidCoords ? 'Manual Location (Pending Review)' :
                source === 'taatom_camera_live' ? `${post.type === 'short' ? 'Short' : 'Photo'} from Taatom Camera (Pending Review)` :
                source === 'gallery_exif' ? 'Gallery EXIF (Pending Review)' :
                source === 'gallery_no_exif' ? 'Gallery No EXIF (Pending Review)' :
                trustLevel === 'suspicious' ? 'Suspicious Pattern (Pending Review)' :
                'Unknown (Pending Review)'
    });
    
    // Calculate distance from previous visit if applicable
    let distanceFromPrevious = null;
    let timeFromPrevious = null;
    let flaggedReason = null;
    
    if (previousVisits.length > 0 && metadata.takenAt) {
      const lastVisit = previousVisits[0];
      distanceFromPrevious = calculateDistance(lastVisit.lat, lastVisit.lng, lat, lng);
      if (lastVisit.takenAt) {
        timeFromPrevious = Math.abs(new Date(metadata.takenAt) - new Date(lastVisit.takenAt)) / (1000 * 60 * 60);
        
        // Check for suspicious travel patterns using configurable thresholds
        if (timeFromPrevious > 0 && distanceFromPrevious > 0) {
          const speed = distanceFromPrevious / timeFromPrevious; // km/h
          if (speed > MAX_REALISTIC_SPEED_KMH && distanceFromPrevious > MIN_DISTANCE_FOR_SPEED_CHECK_KM) {
            flaggedReason = `Impossible travel speed: ${distanceFromPrevious.toFixed(0)}km in ${timeFromPrevious.toFixed(1)}h (${speed.toFixed(0)} km/h)`;
          }
        }
      }
    }
    
    // Create TripVisit
    const tripVisit = new TripVisit({
      user: post.user,
      post: post._id,
      posts: [post._id], // Track all posts at this location
      contentType: metadata.contentType || (post.type === 'short' ? 'short' : 'post'),
      lat,
      lng,
      continent: continent === 'Unknown' ? 'Unknown' : continent.toUpperCase(),
      country: country || 'Unknown', // Use detected place country or fallback
      city: city || null, // Use detected place city if available
      address,
      spotType: post.spotType || null, // Copy from post
      travelInfo: post.travelInfo || null, // Copy from post
      source,
      trustLevel,
      verificationStatus,
      verificationReason,
      takenAt: metadata.takenAt || post.createdAt,
      uploadedAt: post.createdAt,
      isActive: post.isActive !== false,
      metadata: {
        exifAvailable: metadata.hasExifGps || false,
        exifTimestamp: metadata.takenAt || null,
        distanceFromPrevious,
        timeFromPrevious,
        flaggedReason: flaggedReason || null
      }
    });
    
    try {
      await tripVisit.save();
    } catch (saveErr) {
      if (saveErr?.code === 11000 && post?._id) {
        const raced = await TripVisit.findOne({ post: post._id });
        if (raced) return raced;
      }
      throw saveErr;
    }
    logger.info(`✅ Created TripVisit ${tripVisit._id} for post ${post._id}: source=${source}, trustLevel=${trustLevel}, verificationStatus=${verificationStatus}, lat=${lat}, lng=${lng}`);
    
    // Log if this will contribute to TripScore
    if (verificationStatus === 'auto_verified' || verificationStatus === 'approved') {
      logger.info(`🎯 TripVisit ${tripVisit._id} will contribute to TripScore (${verificationStatus})`);
    }
    
    // Send notification if pending review (fire-and-forget)
    if (verificationStatus === 'pending_review') {
      sendPendingReviewNotification(post.user, tripVisit).catch(err => {
        logger.error('Failed to send pending review notification:', err);
      });
    }
    
    return tripVisit;
  } catch (error) {
    logger.error('Error creating TripVisit from post:', error);
    // Don't throw - TripVisit creation failure shouldn't break post creation
    return null;
  }
};

/**
 * Update TripVisit from Post (when post is updated or visit already exists)
 * @param {Object} post - Post document
 * @param {Object} metadata - Additional metadata
 * @param {String} existingVisitId - Optional existing visit ID
 * @returns {Object|null} Updated TripVisit or null
 */
const updateTripVisitFromPost = async (post, metadata = {}, existingVisitId = null) => {
  try {
    // Validate post has location data (address or coordinates)
    if (!post.location || (!post.location.address && !post.location.coordinates)) {
      // If post no longer has location data, deactivate visit
      if (existingVisitId) {
        await TripVisit.findByIdAndUpdate(existingVisitId, { isActive: false });
      }
      return null;
    }
    
    // Extract coordinates - may be 0,0 for manual locations
    let lat = post.location.coordinates?.latitude ?? 0;
    let lng = post.location.coordinates?.longitude ?? 0;
    let address = post.location.address || 'Unknown Location';
    
    // Check if coordinates are valid (not 0,0)
    let hasValidCoords = 
      typeof lat === 'number' &&
      typeof lng === 'number' &&
      !(lat === 0 && lng === 0);
    
    let tripVisit;
    if (existingVisitId) {
      tripVisit = await TripVisit.findById(existingVisitId);
      if (!tripVisit) {
        // Visit was deleted, create new one
        return await createTripVisitFromPost(post, metadata);
      }
    } else {
      // Try to find existing visit - only if we have valid coordinates
      if (hasValidCoords) {
        const existing = await findExistingVisit(post.user, lat, lng);
        if (existing) {
          tripVisit = existing;
        } else {
          // Create new visit
          return await createTripVisitFromPost(post, metadata);
        }
      } else {
        // Manual location - create new visit
        return await createTripVisitFromPost(post, metadata);
      }
    }
    
    // Use detected place data if available (from Google Maps API)
    let city = null;
    let country = 'Unknown';
    
    if (post.detectedPlace) {
      // Priority: Use detected place data from Google Maps API
      city = post.detectedPlace.city || null;
      country = post.detectedPlace.country || getCountryFromLocation(address);
      
      // If detected place has coordinates, use them (more accurate)
      if (post.detectedPlace.latitude && post.detectedPlace.longitude) {
        const detectedLat = post.detectedPlace.latitude;
        const detectedLng = post.detectedPlace.longitude;
        
        // Only override if detected place coordinates are valid
        if (detectedLat !== 0 && detectedLng !== 0) {
          lat = detectedLat;
          lng = detectedLng;
          hasValidCoords = true;
        }
      }
    } else {
      // Fallback: Try to extract from address
      country = getCountryFromLocation(address);
    }

    const hasMeaningfulAddress = 
      post.location.address && 
      post.location.address.trim() !== '' && 
      post.location.address.trim() !== 'Unknown Location';

    // Geocode if coordinates are still invalid (0,0) but address is meaningful
    if (!hasValidCoords && hasMeaningfulAddress) {
      try {
        const { geocodeAddress } = require('../utils/geocoder');
        const geocoded = await geocodeAddress(address);
        if (geocoded) {
          lat = geocoded.lat;
          lng = geocoded.lng;
          hasValidCoords = true;
          address = geocoded.formattedAddress || address;
          if (geocoded.city) city = geocoded.city;
          if (geocoded.country) country = geocoded.country;
          logger.info(`🎯 Successfully geocoded address "${address}" to (${lat}, ${lng}) during TripVisit update`);
        }
      } catch (geocodeErr) {
        logger.warn('Failed to geocode manual location on update:', geocodeErr);
      }
    }
    
    let continent = getContinentFromLocation(address);
    if (continent === 'Unknown') {
      continent = getContinentFromCoordinates(lat, lng);
    }
    
    // If we have detected place country, use it for continent detection too
    if (post.detectedPlace?.country && continent === 'Unknown') {
      const countryLower = post.detectedPlace.country.toLowerCase();
      if (countryLower.includes('india') || countryLower.includes('china') || 
          countryLower.includes('japan') || countryLower.includes('thailand') ||
          countryLower.includes('singapore') || countryLower.includes('malaysia') ||
          countryLower.includes('indonesia') || countryLower.includes('korea')) {
        continent = 'ASIA';
      } else if (countryLower.includes('france') || countryLower.includes('germany') ||
                 countryLower.includes('italy') || countryLower.includes('spain') ||
                 countryLower.includes('united kingdom') || countryLower.includes('uk')) {
        continent = 'EUROPE';
      } else if (countryLower.includes('united states') || countryLower.includes('usa') ||
                 countryLower.includes('canada') || countryLower.includes('mexico')) {
        continent = 'NORTH AMERICA';
      } else if (countryLower.includes('brazil') || countryLower.includes('argentina') ||
                 countryLower.includes('chile') || countryLower.includes('peru')) {
        continent = 'SOUTH AMERICA';
      } else if (countryLower.includes('australia') || countryLower.includes('new zealand')) {
        continent = 'AUSTRALIA';
      } else if (countryLower.includes('egypt') || countryLower.includes('south africa') ||
                 countryLower.includes('nigeria') || countryLower.includes('kenya')) {
        continent = 'AFRICA';
      }
    }
    
    const source = determineSource(post, metadata);
    
    // Re-evaluate trust level
    const previousVisits = await getUserPreviousVisits(post.user.toString());
    let trustLevel = await assignTrustLevel({
      source,
      lat,
      lng,
      takenAt: metadata.takenAt || post.createdAt,
      uploadedAt: post.createdAt
    }, previousVisits);
    
    // Set verification status based on source and coordinates
    // UPDATED RULE: All content taken from Taatom camera requires admin review
    // - Photos (type === 'photo') from Taatom camera → pending_review
    // - Videos/shorts (type === 'short') from Taatom camera → pending_review
    // - All other scenarios → pending review
    let verificationStatus = 'pending_review';
    let verificationReason = null;
    
    // Priority 1: Check for suspicious patterns (regardless of source)
    if (trustLevel === 'suspicious') {
      verificationStatus = 'pending_review';
      verificationReason = 'suspicious_pattern';
    }
    // Priority 2: Manual location (0,0 coordinates) - always pending review
    else if (!hasValidCoords) {
      verificationStatus = 'pending_review';
      verificationReason = 'manual_location';
      // Override trust level for manual locations
      trustLevel = 'unverified';
    }
    // Priority 3: Content from Taatom camera (photos OR videos/shorts) - requires review
    // Even if taken from user's own camera, it must be reviewed by admin
    else if (source === 'taatom_camera_live') {
      verificationStatus = 'pending_review';
      verificationReason = 'photo_from_camera_requires_review';
    }
    // Priority 4: All other cases go to pending review:
    // - Photos from gallery (source !== 'taatom_camera_live')
    // - Videos/shorts from gallery (source !== 'taatom_camera_live')
    // - Gallery with EXIF GPS
    // - Gallery without EXIF
    // - Manual locations
    else {
      verificationStatus = 'pending_review';
      if (source === 'gallery_exif') {
        verificationReason = 'gallery_exif_requires_review';
      } else if (source === 'gallery_no_exif') {
        verificationReason = 'no_exif';
      } else if (source === 'manual_only') {
        verificationReason = 'manual_location';
      } else {
        verificationReason = 'requires_admin_review';
      }
    }
    
    // Add this post to the posts array if not already tracked
    if (post._id) {
      const postIdStr = post._id.toString();
      const existingIds = (tripVisit.posts || []).map(id => id.toString());
      if (!existingIds.includes(postIdStr)) {
        tripVisit.posts = [...(tripVisit.posts || []), post._id];
      }
    }

    // Update visit
    tripVisit.lat = lat;
    tripVisit.lng = lng;
    tripVisit.continent = continent === 'Unknown' ? 'Unknown' : continent.toUpperCase();
    tripVisit.country = country || 'Unknown'; // Use detected place country or fallback
    tripVisit.city = city || null; // Use detected place city if available
    tripVisit.address = address;
    tripVisit.source = source;
    tripVisit.trustLevel = trustLevel;
    tripVisit.verificationStatus = verificationStatus;
    tripVisit.verificationReason = verificationReason;
    tripVisit.uploadedAt = post.createdAt;
    tripVisit.isActive = post.isActive !== false;
    tripVisit.contentType = metadata.contentType || (post.type === 'short' ? 'short' : 'post');
    
    if (metadata.takenAt) {
      tripVisit.takenAt = metadata.takenAt;
    }
    
    await tripVisit.save();
    logger.info(`✅ Updated TripVisit ${tripVisit._id} for post ${post._id}: source=${source}, trustLevel=${trustLevel}, verificationStatus=${verificationStatus}, lat=${lat}, lng=${lng}`);
    
    // Log if this will contribute to TripScore
    if (verificationStatus === 'auto_verified' || verificationStatus === 'approved') {
      logger.info(`🎯 TripVisit ${tripVisit._id} will contribute to TripScore (${verificationStatus})`);
    }
    
    return tripVisit;
  } catch (error) {
    logger.error('Error updating TripVisit from post:', error);
    return null;
  }
};

/**
 * Create TripVisit from Short (similar to post)
 * @param {Object} short - Short document (Post with type='short')
 * @param {Object} metadata - Additional metadata
 * @returns {Object|null} Created TripVisit or null
 */
const createTripVisitFromShort = async (short, metadata = {}) => {
  // Shorts use the same Post model, so we can reuse the post function
  return await createTripVisitFromPost(short, { ...metadata, contentType: 'short' });
};

/**
 * Update TripVisit from Short
 * @param {Object} short - Short document
 * @param {Object} metadata - Additional metadata
 * @param {String} existingVisitId - Optional existing visit ID
 * @returns {Object|null} Updated TripVisit or null
 */
const updateTripVisitFromShort = async (short, metadata = {}, existingVisitId = null) => {
  return await updateTripVisitFromPost(short, { ...metadata, contentType: 'short' }, existingVisitId);
};

/**
 * Delete or deactivate TripVisit when post/short is deleted
 * @param {String} postId - Post/Short ID
 * @param {String} contentType - 'post' or 'short'
 * @returns {Promise<void>}
 */
const deleteTripVisitForContent = async (postId, contentType = 'post') => {
  try {
    // Find visits first to get journey references before updating/deactivating them
    const visits = await TripVisit.find({ post: postId, contentType }).select('journey').lean();
    const journeyIds = [...new Set(visits.map(v => v.journey?.toString()).filter(Boolean))];

    await TripVisit.updateMany(
      { 
        post: postId,
        contentType 
      },
      { 
        isPostDeleted: true,
        isActive: false
      }
    );
    logger.debug(`Marked TripVisits as deleted and inactive for ${contentType} ${postId}`);

    // Recalculate TripScore for any affected journeys
    if (journeyIds.length > 0) {
      for (const journeyId of journeyIds) {
        try {
          await recalculateJourneyTripScore(journeyId);
          logger.debug(`Recalculated TripScore for journey ${journeyId} after deleting content ${postId}`);
        } catch (err) {
          logger.error(`Error recalculating journey ${journeyId} TripScore on delete:`, err);
        }
      }
    }
  } catch (error) {
    logger.error('Error deleting TripVisit:', error);
  }
};

/**
 * Send pending review notification via chat
 * Fire-and-forget, does not block TripVisit creation
 */
/**
 * Create support chat and send notification when TripVisit is pending review
 * Uses the new admin support chat service
 */
const sendPendingReviewNotification = async (userId, tripVisit) => {
  try {
    // Get or create support conversation
    const convo = await getOrCreateSupportConversation({
      userId: userId.toString(),
      reason: 'trip_verification',
      refId: tripVisit._id.toString()
    });

    // Send initial message
    const message = '👋 Your recent post is under verification.\nWe\'ll notify you shortly. You may reply here if needed.';
    await sendSystemMessage({
      conversationId: convo._id.toString(),
      messageText: message
    });

    // Emit socket event if available
    try {
      const { getIO } = require('../socket');
      const io = getIO();
      if (io && io.of('/app')) {
        const nsp = io.of('/app');
        const lastMessage = convo.messages[convo.messages.length - 1];
        nsp.to(`user:${userId}`).emit('message:new', { 
          chatId: convo._id, 
          message: lastMessage
        });
        nsp.to(`user:${userId}`).emit('chat:update', { 
          chatId: convo._id, 
          lastMessage: message, 
          timestamp: lastMessage.timestamp 
        });
      }
    } catch (socketError) {
      logger.debug('Socket not available for pending review notification:', socketError);
    }

    logger.debug(`Pending review notification sent to user ${userId} via support chat`);
  } catch (error) {
    logger.error('Error sending pending review notification:', error);
  }
};

/**
 * Recalculates and updates the tripScoreAwarded field for a journey
 * based on unique, verified TripVisits linked to it.
 * @param {String} journeyId - The Journey ID
 * @returns {Promise<Number>} The new calculated tripScoreAwarded
 */
const recalculateJourneyTripScore = async (journeyId) => {
  try {
    const Journey = require('../models/Journey');
    
    // Find all verified, active TripVisits linked to this journey
    const visits = await TripVisit.find({
      journey: journeyId,
      isActive: true,
      verificationStatus: { $in: VERIFIED_STATUSES }
    }).lean();

    // Group by 3-decimal-place coordinates to ensure uniqueness
    const uniqueVisits = new Set();
    visits.forEach(v => {
      if (typeof v.lat === 'number' && typeof v.lng === 'number') {
        const roundLat = Math.round(v.lat * 1000) / 1000;
        const roundLng = Math.round(v.lng * 1000) / 1000;
        const key = `${roundLat.toFixed(3)},${roundLng.toFixed(3)}`;
        uniqueVisits.add(key);
      }
    });

    const calculatedScore = uniqueVisits.size;

    // Update the journey document in the database
    await Journey.findByIdAndUpdate(journeyId, {
      tripScoreAwarded: calculatedScore
    });

    logger.info(`🔄 Recalculated TripScore for journey ${journeyId}: ${calculatedScore} points (from ${visits.length} verified visits)`);
    return calculatedScore;
  } catch (error) {
    logger.error(`Error recalculating TripScore for journey ${journeyId}:`, error);
    return 0;
  }
};

module.exports = {
  createTripVisitFromPost,
  updateTripVisitFromPost,
  createTripVisitFromShort,
  updateTripVisitFromShort,
  deleteTripVisitForContent,
  assignTrustLevel,
  determineSource,
  getUserPreviousVisits,
  findExistingVisit,
  recalculateJourneyTripScore
};


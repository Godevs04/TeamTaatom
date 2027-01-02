const mongoose = require('mongoose');
const Locale = require('../models/Locale');
const { deleteLocaleImage } = require('../config/cloudinary');
const { buildMediaKey, uploadObject, deleteObject } = require('../services/storage');
const { generateSignedUrl } = require('../services/mediaService');
const { sendSuccess, sendError } = require('../utils/errorCodes');
const logger = require('../utils/logger');
const { escapeRegex } = require('../utils/regexEscape');
const { getCache, setCache, deleteCacheByPattern, CacheKeys, CACHE_TTL } = require('../utils/cache');

const MAX_LOCALE_IMAGES = 10;

async function invalidateLocaleCaches() {
  await deleteCacheByPattern('locales:*').catch(() => {});
}

/**
 * Collect ordered storage keys for a locale doc (gallery + legacy single key).
 */
function collectLocaleImageKeys(localeDoc) {
  const keys = [];
  if (Array.isArray(localeDoc.imageStorageKeys) && localeDoc.imageStorageKeys.length > 0) {
    for (const k of localeDoc.imageStorageKeys) {
      if (k && typeof k === 'string' && !keys.includes(k)) keys.push(k);
    }
  }
  if (keys.length === 0) {
    const fallback = localeDoc.storageKey || localeDoc.cloudinaryKey || localeDoc.imageKey;
    if (fallback) keys.push(fallback);
  }
  return keys;
}

async function buildLocaleImageUrls(localeDoc) {
  const keys = collectLocaleImageKeys(localeDoc);
  const imageUrls = [];
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  for (const key of keys) {
    try {
      let url = null;
      if (key && typeof key === 'string' && (key.startsWith('taatom/') || key.includes('taatom/'))) {
        if (cloudName) {
          url = `https://res.cloudinary.com/${cloudName}/image/upload/w_500,q_auto,f_webp/${key}`;
        } else {
          url = await generateSignedUrl(key, 'LOCALE');
        }
      } else {
        url = await generateSignedUrl(key, 'LOCALE');
      }
      if (url) imageUrls.push(url);
    } catch (error) {
      logger.warn('buildLocaleImageUrls: signed URL failed', {
        key: key ? `${key.substring(0, 72)}…` : null,
        error: error.message
      });
    }
  }
  const primary = imageUrls[0] || null;
  return { imageUrls, imageUrl: primary, cloudinaryUrl: primary };
}

async function attachLocaleImagesToPlain(localeObj) {
  const { imageUrls, imageUrl, cloudinaryUrl } = await buildLocaleImageUrls(localeObj);
  localeObj.imageUrls = imageUrls;
  localeObj.imageUrl = imageUrl;
  localeObj.cloudinaryUrl = cloudinaryUrl;
  localeObj.blurhash = localeObj.blurhash || 'L6PZ|Ye.dHNGo~WhZ~StH?S#xZ$*';
  return localeObj;
}

function gatherUploadFiles(req) {
  const list = [];
  if (req.files?.image?.length) list.push(...req.files.image);
  if (req.files?.images?.length) list.push(...req.files.images);
  return list.slice(0, MAX_LOCALE_IMAGES);
}

async function deleteAllLocaleStorageObjects(locale) {
  const keys = collectLocaleImageKeys(locale);
  const unique = [...new Set(keys.filter(Boolean))];
  for (const keyToDelete of unique) {
    try {
      await deleteObject(keyToDelete);
    } catch (storageError) {
      logger.error('deleteAllLocaleStorageObjects: Sevalla delete failed', { key: keyToDelete?.substring?.(0, 80), storageError });
      try {
        await deleteLocaleImage(keyToDelete);
      } catch (cloudinaryError) {
        logger.error('deleteAllLocaleStorageObjects: legacy delete failed', cloudinaryError);
      }
    }
  }
}

// @desc    Get all active locales (for mobile app)
// @route   GET /api/v1/locales
// @access  Public
const getLocales = async (req, res) => {
  try {
    // Backend Defensive Guards: Validate and sanitize query params
    let { search, countryCode, stateCode, stateProvince, page = 1, limit = 50, includeInactive, spotType, spotTypes, lat, long, sort, order, cursor, idsOnly, ids } = req.query;

    // Public lists stay capped at 100. SuperAdmin (includeInactive) can request up to 200.
    const maxLimit = includeInactive === 'true' ? 200 : 100;
    const parsedLimit = Math.min(Math.max(parseInt(limit) || 50, 1), maxLimit);
    const parsedPage = Math.max(parseInt(page) || 1, 1);


    // Backend Defensive Guards: Validate search query (prevent injection)
    if (search && typeof search !== 'string') {
      logger.warn('Invalid search parameter type:', typeof search);
      search = '';
    }
    if (search) {
      search = search.trim().substring(0, 100); // Cap search length
    }
    
    // Backend Defensive Guards: Validate countryCode
    if (countryCode && typeof countryCode !== 'string') {
      logger.warn('Invalid countryCode parameter type:', typeof countryCode);
      countryCode = '';
    }
    if (countryCode && countryCode.length > 10) {
      logger.warn('countryCode too long, truncating');
      countryCode = countryCode.substring(0, 10);
    }
    
    // Backend Defensive Guards: Validate stateCode
    if (stateCode && typeof stateCode !== 'string') {
      logger.warn('Invalid stateCode parameter type:', typeof stateCode);
      stateCode = '';
    }
    if (stateCode && stateCode.length > 50) {
      logger.warn('stateCode too long, truncating');
      stateCode = stateCode.substring(0, 50);
    }
    
    // Backend Defensive Guards: Validate spotType (single) or spotTypes (multiple)
    if (spotType && typeof spotType !== 'string') {
      logger.warn('Invalid spotType parameter type:', typeof spotType);
      spotType = '';
    }
    
    // Handle multiple spot types (comma-separated or array)
    let spotTypesArray = [];
    if (spotTypes) {
      if (typeof spotTypes === 'string') {
        // Comma-separated string
        spotTypesArray = spotTypes.split(',').map(s => s.trim()).filter(s => s.length > 0);
      } else if (Array.isArray(spotTypes)) {
        spotTypesArray = spotTypes.map(s => String(s).trim()).filter(s => s.length > 0);
      }
    }
    // If single spotType provided, add it to array
    if (spotType && spotType !== 'all' && !spotTypesArray.includes(spotType)) {
      spotTypesArray.push(spotType);
    }

    // For SuperAdmin, allow viewing inactive locales if requested
    const query = includeInactive === 'true' ? {} : { isActive: true };
    
    // Build search conditions
    const searchConditions = [];
    if (search) {
      const escapedSearch = escapeRegex(search);
      searchConditions.push(
        { name: { $regex: escapedSearch, $options: 'i' } },
        { city: { $regex: escapedSearch, $options: 'i' } },
        { country: { $regex: escapedSearch, $options: 'i' } },
        { stateProvince: { $regex: escapedSearch, $options: 'i' } }
      );
    }
    
    // Build state filter conditions (handle optional state fields)
    // Use exact match for stateCode and anchored regex for stateProvince
    // so short codes like "CA" don't substring-match "Yucatan", "Nicaragua", etc.
    // Cross-match both stateCode and stateProvince to handle database inconsistencies.
    const stateConditions = [];
    const queryCode = (stateCode && typeof stateCode === 'string' && stateCode.trim() !== 'all') ? stateCode.trim() : '';
    const queryProvince = (stateProvince && typeof stateProvince === 'string' && stateProvince.trim() !== 'all') ? stateProvince.trim() : '';
    
    if (queryCode || queryProvince) {
      if (queryCode) {
        const escapedCode = queryCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        stateConditions.push(
          { stateCode: queryCode },
          { stateCode: { $regex: `^\\s*${escapedCode}\\s*$`, $options: 'i' } },
          { stateProvince: { $regex: `^\\s*${escapedCode}\\s*$`, $options: 'i' } }
        );
      }
      if (queryProvince) {
        const escapedProvince = queryProvince.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        stateConditions.push(
          { stateProvince: queryProvince },
          { stateProvince: { $regex: `^\\s*${escapedProvince}\\s*$`, $options: 'i' } },
          { stateCode: { $regex: `^\\s*${escapedProvince}\\s*$`, $options: 'i' } }
        );
      }
    }
    
    // Combine search and state filters properly
    const andConditions = [];
    
    if (searchConditions.length > 0) {
      andConditions.push({ $or: searchConditions });
    }
    
    if (stateConditions.length > 0) {
      andConditions.push({ $or: stateConditions });
    }
    
    // Apply country filter directly
    if (countryCode && countryCode !== 'all') {
      query.countryCode = countryCode.toUpperCase();
    }
    
    // Apply combined search and state filters
    if (andConditions.length > 0) {
      if (andConditions.length === 1) {
        // Only one condition, merge it directly
        Object.assign(query, andConditions[0]);
      } else {
        // Multiple conditions, use $and
        query.$and = andConditions;
      }
    }
    
    // Backend Defensive Guards: Add spotType filter if provided (supports multiple)
    // Use case-insensitive regex so "Historical spots" matches "historical spots" etc.
    if (spotTypesArray.length > 0) {
      query.spotTypes = { $in: spotTypesArray.map(s => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')) };
    } else if (spotType && spotType !== 'all') {
      query.spotTypes = { $in: [new RegExp(`^${spotType.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')] };
    }

    // SuperAdmin review tools: return matching ids only, or a specific id set, without image signing.
    if (includeInactive === 'true' && idsOnly === 'true') {
      const idSortFields = { name: 'name', country: 'country', displayOrder: 'displayOrder', createdAt: 'createdAt' };
      const idSortField = idSortFields[sort] || 'displayOrder';
      const idSortDir = order === 'desc' ? -1 : 1;
      const idDocs = await Locale.find(query).select('_id').sort({ [idSortField]: idSortDir, _id: idSortDir }).lean().maxTimeMS(10000);
      return sendSuccess(res, 200, 'Locale ids fetched successfully', {
        ids: idDocs.map((d) => String(d._id)),
        pagination: { currentPage: 1, totalPages: 1, total: idDocs.length, limit: idDocs.length },
      });
    }
    if (includeInactive === 'true' && typeof ids === 'string' && ids.trim()) {
      const idList = ids.split(',').map((v) => v.trim()).filter((v) => mongoose.Types.ObjectId.isValid(v)).slice(0, 200);
      query._id = { $in: idList };
    }

    const localeCacheKey = includeInactive === 'true' ? null : CacheKeys.localeList({
      search: search || '',
      countryCode: (countryCode && countryCode !== 'all') ? countryCode.toUpperCase() : '',
      stateCode: queryCode,
      stateProvince: queryProvince,
      spotTypes: spotTypesArray.slice().sort().join(','),
      lat: lat !== undefined && lat !== '' && !Number.isNaN(parseFloat(lat)) ? Number(parseFloat(lat).toFixed(2)) : '',
      long: long !== undefined && long !== '' && !Number.isNaN(parseFloat(long)) ? Number(parseFloat(long).toFixed(2)) : '',
      sort: sort || '',
      cursor: cursor || '',
      page: parsedPage,
      limit: parsedLimit,
    });
    if (localeCacheKey) {
      const cachedLocales = await getCache(localeCacheKey);
      if (cachedLocales) {
        return sendSuccess(res, 200, 'Locales fetched successfully', cachedLocales);
      }
    }

    // OPTIMIZATION: Use lean() and select only required fields to reduce payload size
    // Exclude large fields that aren't needed: description (can be long), full country name
    // Note: country field removed from select to reduce payload (countryCode is sufficient)
    
    let locales;
    let hasMore = false;
    let nextCursor = null;
    
    if (sort === 'nearest' && lat !== undefined && long !== undefined) {
      const uLat = parseFloat(lat);
      const uLon = parseFloat(long);
      
      if (!isNaN(uLat) && !isNaN(uLon)) {
        // Fetch ALL matching locales for in-memory sorting
        // Fetch ALL matching locales for in-memory sorting
        const allLocales = await Locale.find(query)
          .select('name countryCode stateProvince stateCode city isActive displayOrder _id createdAt latitude longitude altitude spotTypes travelInfo storageKey cloudinaryKey imageKey imageStorageKeys blurhash')
          .lean()
          .maxTimeMS(5000);
          
        // Haversine distance formula
        const calculateDistance = (lat1, lon1, lat2, lon2) => {
          if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return Number.MAX_VALUE;
          const R = 6371; // Radius of Earth in km
          const dLat = (lat2 - lat1) * Math.PI / 180;
          const dLon = (lon2 - lon1) * Math.PI / 180;
          const a = 
            Math.sin(dLat/2) * Math.sin(dLat/2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
            Math.sin(dLon/2) * Math.sin(dLon/2);
          const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
          return R * c;
        };

        // Add distance and sort
        allLocales.forEach(loc => {
          loc.distanceKm = calculateDistance(uLat, uLon, loc.latitude, loc.longitude);
        });
        
        allLocales.sort((a, b) => a.distanceKm - b.distanceKm);
        
        // Filter by cursor (using stable index/offset based cursor to handle changing user coordinates)
        let filteredLocales = allLocales;
        const cursorIndex = parseInt(cursor) || 0;
        if (cursorIndex > 0) {
          filteredLocales = allLocales.slice(cursorIndex);
        }
        
        // Paginate manually
        locales = filteredLocales.slice(0, parsedLimit + 1);
        
        if (locales.length > parsedLimit) {
          hasMore = true;
          locales = locales.slice(0, parsedLimit);
          nextCursor = String(cursorIndex + parsedLimit);
        } else {
          hasMore = false;
          nextCursor = null;
        }
      }
    }
    
    if (!locales) {
      // Fallback: Default sorting
      if (cursor && typeof cursor === 'string' && cursor.includes('_')) {
        const [cursorDisplayOrderStr, cursorId] = cursor.split('_');
        const cursorDisplayOrder = parseInt(cursorDisplayOrderStr) || 0;
        
        if (mongoose.Types.ObjectId.isValid(cursorId)) {
          const cursorCondition = {
            $or: [
              { displayOrder: { $gt: cursorDisplayOrder } },
              { displayOrder: cursorDisplayOrder, _id: { $gt: new mongoose.Types.ObjectId(cursorId) } }
            ]
          };
          
          if (query.$and) {
            query.$and.push(cursorCondition);
          } else {
            const existingKeys = Object.keys(query);
            if (existingKeys.length > 0) {
              query.$and = [
                ...existingKeys.map(k => ({ [k]: query[k] })),
                cursorCondition
              ];
              existingKeys.forEach(k => delete query[k]);
            } else {
              query.$or = cursorCondition.$or;
            }
          }
        }
      }

      const adminSortFields = { name: 'name', country: 'country', displayOrder: 'displayOrder', createdAt: 'createdAt' };
      const adminSortField = includeInactive === 'true' ? adminSortFields[sort] : null;
      const adminSortDir = order === 'asc' ? 1 : -1;
      const sortSpec = adminSortField
        ? { [adminSortField]: adminSortDir, _id: adminSortDir }
        : { displayOrder: 1, _id: 1 };
      // Page numbers (SuperAdmin) must skip. Cursor pagination (mobile) must not, or page 2 repeats page 1.
      const usePageOffset = !cursor;

      let localeQuery = Locale.find(query)
        .select('name country countryCode stateProvince stateCode city isActive displayOrder _id createdAt latitude longitude altitude spotTypes travelInfo storageKey cloudinaryKey imageKey imageStorageKeys blurhash')
        .sort(sortSpec)
        .lean()
        .maxTimeMS(includeInactive === 'true' ? 15000 : 5000);
      const fetchingByIds = includeInactive === 'true' && typeof ids === 'string' && ids.trim();
      if (usePageOffset) {
        localeQuery = localeQuery.skip(fetchingByIds ? 0 : (parsedPage - 1) * parsedLimit).limit(parsedLimit);
      } else {
        localeQuery = localeQuery.limit(parsedLimit + 1);
      }
      locales = await localeQuery;

      if (!usePageOffset && locales.length > parsedLimit) {
        hasMore = true;
        locales = locales.slice(0, parsedLimit);
        const lastItem = locales[locales.length - 1];
        nextCursor = `${lastItem.displayOrder}_${lastItem._id}`;
      } else {
        hasMore = usePageOffset ? locales.length === parsedLimit : false;
        nextCursor = null;
      }

      // Keep the order the admin asked for when fetching a review page by id.
      if (includeInactive === 'true' && typeof ids === 'string' && ids.trim()) {
        const orderIndex = new Map(ids.split(',').map((v, i) => [v.trim(), i]));
        locales.sort((a, b) => (orderIndex.get(String(a._id)) ?? 0) - (orderIndex.get(String(b._id)) ?? 0));
      }
    }
    
    const mappedLocales = await Promise.all(locales.map(async (locale) => {
      const copy = { ...locale };
      if (!collectLocaleImageKeys(copy).length) {
        logger.warn('Locale missing storage key:', { localeId: locale._id });
      }
      return attachLocaleImagesToPlain(copy);
    }));

    // Always count. Skipping the count on page 2 made totalPages collapse and broke Next.
    const total = await Locale.countDocuments(query).maxTimeMS(includeInactive === 'true' ? 8000 : 2000);

    // Include statistics for SuperAdmin when includeInactive is true
    // OPTIMIZATION: Use Promise.all for parallel execution (faster than sequential)
    // These queries use indexes and should be fast
    let statistics = null;
    if (includeInactive === 'true') {
      const [totalLocales, activeLocales, inactiveLocales] = await Promise.all([
        Locale.countDocuments({}).maxTimeMS(2000),
        Locale.countDocuments({ isActive: true }).maxTimeMS(2000),
        Locale.countDocuments({ isActive: false }).maxTimeMS(2000)
      ]);
      statistics = {
        total: totalLocales,
        active: activeLocales,
        inactive: inactiveLocales
      };
    }

    const responseData = {
      locales: mappedLocales,
      pagination: {
        currentPage: parsedPage,
        totalPages: Math.max(1, Math.ceil((total || 0) / parsedLimit)),
        total,
        limit: parsedLimit,
        hasMore: hasMore || (parsedPage * parsedLimit < total),
        nextCursor
      }
    };

    // Add statistics if available (for SuperAdmin)
    if (statistics) {
      responseData.statistics = statistics;
    }

    if (localeCacheKey) {
      await setCache(localeCacheKey, responseData, CACHE_TTL.LOCALE);
    }

    return sendSuccess(res, 200, 'Locales fetched successfully', responseData);
  } catch (error) {
    logger.error('Get locales error:', error);
    return sendError(res, 'SRV_6001', 'Error fetching locales');
  }
};

// @desc    Get single locale by ID
// @route   GET /api/v1/locales/:id
// @access  Public
const getLocaleById = async (req, res) => {
  try {
    const cacheKey = CacheKeys.locale(req.params.id);
    const cached = await getCache(cacheKey);
    if (cached) {
      return sendSuccess(res, 200, 'Locale fetched successfully', cached);
    }

    const locale = await Locale.findById(req.params.id)
      .select('name country countryCode stateProvince stateCode city description isActive displayOrder _id createdAt latitude longitude altitude spotTypes travelInfo storageKey cloudinaryKey imageKey imageStorageKeys blurhash')
      .lean();

    if (!locale) {
      return sendError(res, 'RES_3001', 'Locale not found');
    }

    if (!collectLocaleImageKeys(locale).length) {
      logger.warn('Locale missing storage key:', { localeId: locale._id });
    }
    await attachLocaleImagesToPlain(locale);

    const payload = { locale };
    await setCache(cacheKey, payload, CACHE_TTL.LOCALE);
    return sendSuccess(res, 200, 'Locale fetched successfully', payload);
  } catch (error) {
    logger.error('Get locale by ID error:', error);
    return sendError(res, 'SRV_6001', 'Error fetching locale');
  }
};

// @desc    Upload new locale (SuperAdmin only)
// @route   POST /api/v1/locales/upload
// @access  Private (SuperAdmin)
const uploadLocale = async (req, res) => {
  try {
    const _uploadFiles = gatherUploadFiles(req);
    logger.debug('Upload locale request received:', {
      fileCount: _uploadFiles.length,
      bodyKeys: req.body ? Object.keys(req.body) : [],
    });

    const files = gatherUploadFiles(req);
    if (files.length === 0) {
      logger.error('No files in request');
      return sendError(res, 'FILE_4001', 'Please upload at least one image file');
    }

    const { name, country, countryCode, stateProvince, stateCode, city, description, displayOrder, spotTypes, travelInfo, latitude, longitude, altitude } = req.body;

    if (!name || !country || !countryCode || !city) {
      logger.error('Missing required fields:', { name: !!name, country: !!country, countryCode: !!countryCode, city: !!city });
      return sendError(res, 'VAL_2001', 'Name, country, country code, and city are required');
    }

    const recentLocale = await Locale.findOne({
      name: String(name).trim(),
      countryCode: String(countryCode).trim(),
      city: String(city).trim(),
      createdAt: { $gte: new Date(Date.now() - 15 * 1000) },
    }).sort({ createdAt: -1 });
    if (recentLocale) {
      return sendSuccess(res, 200, 'Locale already uploaded', {
        locale: recentLocale,
        idempotent: true,
      });
    }

    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
    for (const f of files) {
      if (!allowedTypes.includes(f.mimetype)) {
        logger.error('Invalid file type:', f.mimetype);
        return sendError(res, 'FILE_4002', 'Invalid image file format. Supported formats: JPEG, PNG, WebP, GIF');
      }
    }

    if (!process.env.SEVALLA_STORAGE_BUCKET || !process.env.SEVALLA_STORAGE_ENDPOINT) {
      logger.error('Sevalla storage configuration missing');
      return sendError(res, 'SRV_6002', 'Storage is not configured. Please check environment variables.');
    }

    logger.debug('Uploading locale gallery to Sevalla Object Storage...', { count: files.length });
    const imageStorageKeys = [];
    for (const file of files) {
      const extension = file.originalname.split('.').pop() || 'jpg';
      const storageKey = buildMediaKey({
        type: 'locale',
        filename: file.originalname,
        extension
      });
      await uploadObject(file.buffer, storageKey, file.mimetype);
      imageStorageKeys.push(storageKey);
    }
    const primaryKey = imageStorageKeys[0];
    logger.debug('Storage upload successful:', { keys: imageStorageKeys.length });

    // Display order is optional and can be duplicated - no validation needed
    const requestedOrder = parseInt(displayOrder) || 0;

    // Process spotTypes - ensure it's an array
    let processedSpotTypes = [];
    if (spotTypes) {
      if (typeof spotTypes === 'string') {
        // If it's a JSON string, parse it
        try {
          processedSpotTypes = JSON.parse(spotTypes);
        } catch {
          // If not JSON, treat as comma-separated string
          processedSpotTypes = spotTypes.split(',').map(s => s.trim()).filter(s => s.length > 0);
        }
      } else if (Array.isArray(spotTypes)) {
        processedSpotTypes = spotTypes.map(s => String(s).trim()).filter(s => s.length > 0);
      }
    }

    // Process travelInfo - validate against enum
    const validTravelInfo = ['Drivable', 'Walkable', 'Public Transport', 'Flight Required', 'Not Accessible'];
    const processedTravelInfo = travelInfo && validTravelInfo.includes(travelInfo.trim()) 
      ? travelInfo.trim() 
      : 'Drivable';

    // Validate city
    const cityTrimmed = city.trim();
    if (!cityTrimmed || cityTrimmed.length === 0 || cityTrimmed.length > 50) {
      return sendError(res, 'VAL_2001', 'City is required and must be between 1 and 50 characters');
    }

    // Validate and process coordinates
    let processedLatitude = null;
    let processedLongitude = null;
    let processedAltitude = null;
    
    if (latitude !== undefined && longitude !== undefined) {
      const lat = parseFloat(latitude);
      const lng = parseFloat(longitude);
      
      if (!isNaN(lat) && !isNaN(lng)) {
        if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
          processedLatitude = Math.round(lat * 1000) / 1000;
          processedLongitude = Math.round(lng * 1000) / 1000;
        } else {
          logger.warn('Invalid coordinates provided:', { latitude: lat, longitude: lng });
        }
      }
    }

    if (altitude !== undefined && altitude !== null && String(altitude).trim() !== '') {
      const alt = parseFloat(altitude);
      if (!isNaN(alt) && alt >= -500 && alt <= 9000) {
        processedAltitude = Math.round(alt);
      } else {
        logger.warn('Invalid altitude provided:', { altitude: alt });
      }
    }

    const locale = new Locale({
      name: name.trim(),
      country: country.trim(),
      countryCode: countryCode.trim().toUpperCase(),
      stateProvince: stateProvince ? stateProvince.trim() : '',
      stateCode: stateCode ? stateCode.trim() : '',
      city: cityTrimmed,
      description: description ? description.trim() : '',
      storageKey: primaryKey,
      cloudinaryKey: primaryKey,
      imageKey: primaryKey,
      imageStorageKeys,
      createdBy: req.superAdmin._id,
      displayOrder: requestedOrder,
      isActive: true,
      spotTypes: processedSpotTypes,
      travelInfo: processedTravelInfo,
      latitude: processedLatitude,
      longitude: processedLongitude,
      altitude: processedAltitude
    });

    await locale.save();

    // Return locale with dynamically generated signed URL
    const localeResponse = await Locale.findById(locale._id)
      .select('name country countryCode stateProvince stateCode city description isActive displayOrder _id createdAt latitude longitude altitude spotTypes travelInfo storageKey cloudinaryKey imageKey imageStorageKeys blurhash')
      .lean();

    if (localeResponse) {
      await attachLocaleImagesToPlain(localeResponse);
    }

    await invalidateLocaleCaches();
    return sendSuccess(res, 201, 'Locale uploaded successfully', { locale: localeResponse });
  } catch (error) {
    logger.error('Upload locale error:', error);
    logger.error('Upload locale error details:', {
      message: error.message,
      code: error.code,
      statusCode: error.statusCode,
      stack: error.stack
    });
    
    // Provide more specific error messages
    if (error.message?.includes('Invalid') || error.message?.includes('credentials')) {
      return sendError(res, 'SRV_6002', 'Storage credentials are invalid. Please check SEVALLA_STORAGE_ACCESS_KEY and SEVALLA_STORAGE_SECRET_KEY.');
    }
    
    if (error.message?.includes('endpoint') || error.message?.includes('ENOTFOUND')) {
      return sendError(res, 'SRV_6002', 'Storage endpoint is invalid or unreachable. Please check SEVALLA_STORAGE_ENDPOINT.');
    }
    
    if (error.name === 'NoSuchBucket' || error.message?.includes('bucket')) {
      return sendError(res, 'SRV_6002', 'Storage bucket not found. Please check SEVALLA_STORAGE_BUCKET.');
    }
    
    if (error.message?.includes('expiration') || error.message?.includes('presigned')) {
      return sendError(res, 'SRV_6002', 'Invalid URL expiration. Presigned URLs must expire within 7 days.');
    }
    
    return sendError(res, 'SRV_6001', error.message || 'Error uploading locale');
  }
};

// @desc    Delete locale (SuperAdmin only)
// @route   DELETE /api/v1/locales/:id
// @access  Private (SuperAdmin)
const deleteLocaleById = async (req, res) => {
  try {
    const locale = await Locale.findById(req.params.id);
    
    if (!locale) {
      return sendError(res, 'RES_3001', 'Locale not found');
    }

    try {
      await deleteAllLocaleStorageObjects(locale);
    } catch (storageError) {
      logger.error('Error deleting locale media from storage:', storageError);
    }

    // Delete from database
    await Locale.findByIdAndDelete(req.params.id);

    await invalidateLocaleCaches();
    return sendSuccess(res, 200, 'Locale deleted successfully');
  } catch (error) {
    logger.error('Delete locale error:', error);
    return sendError(res, 'SRV_6001', 'Error deleting locale');
  }
};

// @desc    Toggle locale active/inactive status
// @route   PATCH /api/v1/locales/:id/toggle
// @access  SuperAdmin only
const toggleLocaleStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;

    if (typeof isActive !== 'boolean') {
      return sendError(res, 'VAL_2001', 'isActive must be a boolean value');
    }

    const locale = await Locale.findById(id);
    if (!locale) {
      return sendError(res, 'SRV_6001', 'Locale not found');
    }

    locale.isActive = isActive;
    await locale.save();

    logger.info(`Locale ${id} status changed to ${isActive ? 'active' : 'inactive'}`);

    await invalidateLocaleCaches();
    return sendSuccess(res, 200, `Locale ${isActive ? 'activated' : 'deactivated'} successfully`, {
      locale: {
        _id: locale._id,
        name: locale.name,
        country: locale.country,
        isActive: locale.isActive
      }
    });
  } catch (error) {
    logger.error('Toggle locale status error:', error);
    return sendError(res, 'SRV_6001', 'Error toggling locale status');
  }
};

// @desc    Update locale details
// @route   PUT /api/v1/locales/:id
// @access  SuperAdmin only
const updateLocale = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, country, countryCode, stateProvince, stateCode, city, description, displayOrder, spotTypes, travelInfo, latitude, longitude, altitude } = req.body;

    const locale = await Locale.findById(id);
    if (!locale) {
      return sendError(res, 'SRV_6001', 'Locale not found');
    }

    const newFiles = gatherUploadFiles(req);
    const replaceGalleryRaw = req.body.replaceGallery;
    const appendGallery =
      replaceGalleryRaw === false ||
      replaceGalleryRaw === 'false' ||
      replaceGalleryRaw === '0' ||
      (typeof replaceGalleryRaw === 'string' &&
        ['append', 'add'].includes(String(replaceGalleryRaw).trim().toLowerCase()));

    const hasStorageKey =
      locale.storageKey ||
      locale.cloudinaryKey ||
      locale.imageKey ||
      (Array.isArray(locale.imageStorageKeys) && locale.imageStorageKeys.length > 0);

    if (!hasStorageKey && (!newFiles || newFiles.length === 0)) {
      logger.error(`Locale ${id} is missing image data and no replacement files were uploaded`);
      return sendError(res, 'SRV_6001', 'Locale is missing required image data. Please contact support.');
    }

    // Populate legacy fields for backward compatibility if they don't exist
    if (!locale.cloudinaryKey && locale.storageKey) {
      locale.cloudinaryKey = locale.storageKey;
    }
    if (!locale.cloudinaryKey && locale.imageKey) {
      locale.cloudinaryKey = locale.imageKey;
    }
    if (!locale.storageKey && locale.cloudinaryKey) {
      locale.storageKey = locale.cloudinaryKey;
    }
    if (!locale.storageKey && locale.imageKey) {
      locale.storageKey = locale.imageKey;
    }

    // Update fields if provided
    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length === 0 || name.length > 200) {
        return sendError(res, 'VAL_2001', 'Name must be between 1 and 200 characters');
      }
      locale.name = name.trim();
    }

    if (country !== undefined) {
      if (typeof country !== 'string' || country.trim().length === 0 || country.length > 200) {
        return sendError(res, 'VAL_2001', 'Country must be between 1 and 200 characters');
      }
      locale.country = country.trim();
    }

    if (countryCode !== undefined) {
      if (typeof countryCode !== 'string' || countryCode.trim().length === 0 || countryCode.length > 10) {
        return sendError(res, 'VAL_2001', 'Country code must be between 1 and 10 characters');
      }
      locale.countryCode = countryCode.trim().toUpperCase();
    }

    if (stateProvince !== undefined) {
      locale.stateProvince = stateProvince ? stateProvince.trim() : '';
    }

    if (stateCode !== undefined) {
      locale.stateCode = stateCode ? stateCode.trim() : '';
    }

    if (city !== undefined) {
      if (typeof city !== 'string' || city.trim().length === 0 || city.length > 50) {
        return sendError(res, 'VAL_2001', 'City is required and must be between 1 and 50 characters');
      }
      locale.city = city.trim();
    }

    if (description !== undefined) {
      if (typeof description !== 'string' || description.length > 1000) {
        return sendError(res, 'VAL_2001', 'Description must be less than 1000 characters');
      }
      locale.description = description ? description.trim() : '';
    }

    if (displayOrder !== undefined) {
      const orderNum = parseInt(displayOrder);
      if (isNaN(orderNum) || orderNum < 0) {
        return sendError(res, 'VAL_2001', 'Display order must be a positive number');
      }
      
      // Display order can be duplicated - no uniqueness validation needed
      locale.displayOrder = orderNum;
    }

    // Handle spotTypes update
    if (spotTypes !== undefined) {
      let processedSpotTypes = [];
      if (spotTypes) {
        if (typeof spotTypes === 'string') {
          try {
            processedSpotTypes = JSON.parse(spotTypes);
          } catch {
            processedSpotTypes = spotTypes.split(',').map(s => s.trim()).filter(s => s.length > 0);
          }
        } else if (Array.isArray(spotTypes)) {
          processedSpotTypes = spotTypes.map(s => String(s).trim()).filter(s => s.length > 0);
        }
      }
      locale.spotTypes = processedSpotTypes;
    }

    // Handle travelInfo update
    if (travelInfo !== undefined) {
      const validTravelInfo = ['Drivable', 'Walkable', 'Public Transport', 'Flight Required', 'Not Accessible'];
      if (validTravelInfo.includes(travelInfo.trim())) {
        locale.travelInfo = travelInfo.trim();
      } else {
        return sendError(res, 'VAL_2001', `Invalid travelInfo. Must be one of: ${validTravelInfo.join(', ')}`);
      }
    }

    if (latitude !== undefined && longitude !== undefined) {
      const lat = parseFloat(latitude);
      const lng = parseFloat(longitude);
      
      if (!isNaN(lat) && !isNaN(lng)) {
        if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
          locale.latitude = Math.round(lat * 1000) / 1000;
          locale.longitude = Math.round(lng * 1000) / 1000;
        } else {
          logger.warn('Invalid coordinates provided for update:', { latitude: lat, longitude: lng });
          // Don't fail the update, just log the warning
        }
      } else if (latitude === null && longitude === null) {
        // Allow explicitly setting to null to clear coordinates
        locale.latitude = null;
        locale.longitude = null;
      }
    }

    if (altitude !== undefined) {
      if (altitude === null || String(altitude).trim() === '') {
        locale.altitude = null;
      } else {
        const alt = parseFloat(altitude);
        if (!isNaN(alt) && alt >= -500 && alt <= 9000) {
          locale.altitude = Math.round(alt);
        } else {
          logger.warn('Invalid altitude provided for update:', { altitude: alt });
        }
      }
    }

    // Also update legacy fields for backward compatibility
    // Ensure all storage key fields are synchronized
    const primaryStorageKey = locale.storageKey || locale.cloudinaryKey || locale.imageKey;
    if (primaryStorageKey) {
      if (!locale.storageKey) locale.storageKey = primaryStorageKey;
      if (!locale.cloudinaryKey) locale.cloudinaryKey = primaryStorageKey;
      if (!locale.imageKey) locale.imageKey = primaryStorageKey;
    }

    if (newFiles && newFiles.length > 0) {
      const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
      for (const file of newFiles) {
        if (!allowedTypes.includes(file.mimetype)) {
          return sendError(res, 'FILE_4002', 'Invalid image file format. Supported formats: JPEG, PNG, WebP, GIF');
        }
      }
      if (appendGallery) {
        const existingKeys = collectLocaleImageKeys(locale);
        const room = MAX_LOCALE_IMAGES - existingKeys.length;
        if (room <= 0) {
          return sendError(
            res,
            'VAL_2001',
            `Gallery already has the maximum of ${MAX_LOCALE_IMAGES} images. Replace the gallery or remove images first.`
          );
        }
        const toAdd = newFiles.slice(0, room);
        const mergedKeys = [...existingKeys];
        for (const file of toAdd) {
          const extension = file.originalname.split('.').pop() || 'jpg';
          const storageKeyNew = buildMediaKey({
            type: 'locale',
            filename: file.originalname,
            extension
          });
          await uploadObject(file.buffer, storageKeyNew, file.mimetype);
          mergedKeys.push(storageKeyNew);
        }
        const primary = mergedKeys[0];
        locale.storageKey = primary;
        locale.cloudinaryKey = primary;
        locale.imageKey = primary;
        locale.imageStorageKeys = mergedKeys;
      } else {
        await deleteAllLocaleStorageObjects(locale);
        const imageStorageKeys = [];
        for (const file of newFiles) {
          const extension = file.originalname.split('.').pop() || 'jpg';
          const storageKeyNew = buildMediaKey({
            type: 'locale',
            filename: file.originalname,
            extension
          });
          await uploadObject(file.buffer, storageKeyNew, file.mimetype);
          imageStorageKeys.push(storageKeyNew);
        }
        const primary = imageStorageKeys[0];
        locale.storageKey = primary;
        locale.cloudinaryKey = primary;
        locale.imageKey = primary;
        locale.imageStorageKeys = imageStorageKeys;
      }
    }

    await locale.save();

    logger.info(`Locale ${id} updated successfully`);

    const updatedLean = await Locale.findById(id).lean();
    await attachLocaleImagesToPlain(updatedLean);

    await invalidateLocaleCaches();
    return sendSuccess(res, 200, 'Locale updated successfully', {
      locale: {
        _id: updatedLean._id,
        name: updatedLean.name,
        country: updatedLean.country,
        countryCode: updatedLean.countryCode,
        stateProvince: updatedLean.stateProvince,
        stateCode: updatedLean.stateCode,
        city: updatedLean.city,
        description: updatedLean.description,
        displayOrder: updatedLean.displayOrder,
        isActive: updatedLean.isActive,
        spotTypes: updatedLean.spotTypes || [],
        travelInfo: updatedLean.travelInfo || 'Drivable',
        latitude: updatedLean.latitude,
        longitude: updatedLean.longitude,
        altitude: updatedLean.altitude,
        imageUrl: updatedLean.imageUrl,
        imageUrls: updatedLean.imageUrls,
        cloudinaryUrl: updatedLean.cloudinaryUrl,
        blurhash: updatedLean.blurhash || 'L6PZ|Ye.dHNGo~WhZ~StH?S#xZ$*'
      }
    });
  } catch (error) {
    logger.error('Update locale error:', error);
    return sendError(res, 'SRV_6001', 'Error updating locale');
  }
};

// @desc    Get all unique countries from locales (for filter dropdown)
// @route   GET /api/v1/locales/countries
// @access  Public
const getUniqueCountries = async (req, res) => {
  try {
    const cached = await getCache(CacheKeys.localeCountries());
    if (cached) {
      return sendSuccess(res, 200, 'Countries fetched successfully', cached);
    }
    // Try aggregation first (no allowDiskUse - not supported on MongoDB Atlas M0/free tier)
    const matchStage = {
      isActive: true,
      countryCode: { $exists: true, $nin: [null, ''] }
    };
    const aggregationPipeline = [
      { $match: matchStage },
      {
        $group: {
          _id: '$countryCode',
          country: { $first: '$country' },
          count: { $sum: 1 }
        }
      },
      {
        $project: {
          _id: 0,
          code: '$_id',
          name: {
            $cond: {
              if: { $and: [{ $ne: ['$country', null] }, { $ne: ['$country', ''] }] },
              then: '$country',
              else: '$_id'
            }
          },
          localeCount: '$count'
        }
      },
      { $sort: { name: 1 } }
    ];

    let uniqueCountries;
    try {
      uniqueCountries = await Locale.aggregate(aggregationPipeline).option({ maxTimeMS: 10000 });
    } catch (aggError) {
      // Fallback: use distinct + find for compatibility (e.g. Atlas M0 without allowDiskUse)
      logger.warn('Aggregation failed, using distinct fallback:', aggError.message);
      const countryCodes = await Locale.distinct('countryCode', matchStage);
      const countriesWithDetails = await Promise.all(
        countryCodes.map(async (code) => {
          const sample = await Locale.findOne(
            { ...matchStage, countryCode: code },
            { country: 1 }
          ).lean();
          const count = await Locale.countDocuments({ ...matchStage, countryCode: code });
          return {
            code,
            name: sample?.country || code,
            localeCount: count
          };
        })
      );
      uniqueCountries = countriesWithDetails.sort((a, b) =>
        (a.name || '').localeCompare(b.name || '')
      );
    }

    const countryPayload = { countries: uniqueCountries };
    await setCache(CacheKeys.localeCountries(), countryPayload, CACHE_TTL.LONG);
    return sendSuccess(res, 200, 'Countries fetched successfully', countryPayload);
  } catch (error) {
    logger.error('Get unique countries error:', error);
    return sendError(res, 'SRV_6001', 'Error fetching countries');
  }
};

// @desc    Get unique states/regions for a country (from active locales)
// @route   GET /api/v1/locales/states?countryCode=IN
// @access  Public
const getUniqueStates = async (req, res) => {
  try {
    const { countryCode } = req.query;
    if (!countryCode || typeof countryCode !== 'string' || countryCode.trim() === '') {
      return sendError(res, 'VAL_4001', 'countryCode is required');
    }
    const code = countryCode.trim().toUpperCase();
    const cached = await getCache(CacheKeys.localeStates(code));
    if (cached) {
      return sendSuccess(res, 200, 'States fetched successfully', cached);
    }
    const states = await Locale.aggregate([
      { $match: { isActive: true, countryCode: code } },
      {
        $project: {
          stateCode: { $ifNull: ['$stateCode', ''] },
          stateProvince: { $ifNull: ['$stateProvince', ''] }
        }
      },
      { $group: { _id: { stateCode: '$stateCode', stateProvince: '$stateProvince' } } },
      {
        $project: {
          _id: 0,
          stateCode: '$_id.stateCode',
          stateProvince: '$_id.stateProvince'
        }
      },
      { $sort: { stateProvince: 1, stateCode: 1 } }
    ]).option({ maxTimeMS: 10000 });
    const statePayload = { states };
    await setCache(CacheKeys.localeStates(code), statePayload, CACHE_TTL.LONG);
    return sendSuccess(res, 200, 'States fetched successfully', statePayload);
  } catch (error) {
    logger.error('Get unique states error:', error);
    return sendError(res, 'SRV_6001', 'Error fetching states');
  }
};

// @desc    Get all distinct spot types from active locales
// @route   GET /api/v1/locales/spot-types
// @access  Public
const getSpotTypes = async (req, res) => {
  try {
    const cached = await getCache(CacheKeys.localeSpotTypes());
    if (cached) {
      return sendSuccess(res, 200, 'Spot types fetched successfully', cached);
    }
    const result = await Locale.aggregate([
      { $match: { isActive: true, spotTypes: { $exists: true, $ne: [] } } },
      { $unwind: '$spotTypes' },
      { $group: { _id: '$spotTypes' } },
      { $sort: { _id: 1 } },
      { $project: { _id: 0, name: '$_id' } }
    ]).option({ maxTimeMS: 10000 });
    const spotTypes = result.map((r) => r.name).filter(Boolean);
    const spotPayload = { spotTypes };
    await setCache(CacheKeys.localeSpotTypes(), spotPayload, CACHE_TTL.LONG);
    return sendSuccess(res, 200, 'Spot types fetched successfully', spotPayload);
  } catch (error) {
    logger.error('Get spot types error:', error);
    return sendError(res, 'SRV_6001', 'Error fetching spot types');
  }
};

module.exports = {
  getLocales,
  getLocaleById,
  uploadLocale,
  deleteLocaleById,
  toggleLocaleStatus,
  updateLocale,
  getUniqueCountries,
  getUniqueStates,
  getSpotTypes
};


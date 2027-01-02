import React, { useState, useEffect } from 'react'
import PropTypes from 'prop-types'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import logger from '../utils/logger'

const ProtectedRoute = ({ children }) => {
  const { user, loading, isInitialized } = useAuth()
  const [fallbackTimeout, setFallbackTimeout] = useState(false)

  // Fallback timeout to prevent infinite loading
  useEffect(() => {
    const timeout = setTimeout(() => {
      if (loading || !isInitialized) {
        logger.warn('Auth loading timeout - forcing redirect to login')
        setFallbackTimeout(true)
      }
    }, 15000) // 15 second timeout

    return () => clearTimeout(timeout)
  }, [loading, isInitialized])

  // Show loading spinner while initializing or loading
  if ((loading || !isInitialized) && !fallbackTimeout) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#eef2f0]">
        <div className="text-center">
          <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-[#1b5e54] mx-auto"></div>
          <p className="mt-4 text-[#13241f]">Loading SuperAdmin</p>
        </div>
      </div>
    )
  }

  // Redirect to login if no user or timeout occurred
  if (!user || fallbackTimeout) {
    return <Navigate to="/login" replace />
  }

  return children
}

ProtectedRoute.propTypes = {
  children: PropTypes.node.isRequired
}

export default ProtectedRoute
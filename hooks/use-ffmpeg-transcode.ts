import { useState, useCallback, useRef } from 'react'
import { FFmpeg } from '@ffmpeg/ffmpeg'
import { fetchFile, toBlobURL } from '@ffmpeg/util'

export interface TranscodeMetadata {
  album?: string
  title?: string
  artist?: string
  date?: string
  track?: string
  disc?: string
  catalogNumber?: string
}

interface TranscodeOptions {
  onProgress?: (progress: number, time?: number) => void
  onError?: (error: string) => void
  metadata?: TranscodeMetadata
}

interface TranscodeResult {
  success: boolean
  outputFile?: File
  error?: string
}

// Supported lossless audio formats
const LOSSLESS_FORMATS = ['.flac', '.wav', '.aiff', '.aif', '.wv', '.ape', '.tta', '.dsf', '.dff']

export function useFFmpegTranscode() {
  const ffmpegRef = useRef<FFmpeg | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [isTranscoding, setIsTranscoding] = useState(false)
  const [isLoaded, setIsLoaded] = useState(false)

  const loadFFmpeg = useCallback(async (): Promise<FFmpeg | null> => {
    if (ffmpegRef.current) return ffmpegRef.current

    setIsLoading(true)
    try {
      const ffmpeg = new FFmpeg()
      const baseURL = "https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd"
      
      await ffmpeg.load({
        coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, "application/wasm"),
      })
      
      ffmpegRef.current = ffmpeg
      setIsLoaded(true)
      return ffmpeg
    } catch (error) {
      console.error("Failed to load FFmpeg:", error)
      setIsLoaded(false)
      return null
    } finally {
      setIsLoading(false)
    }
  }, [])

  const transcodeToAac = useCallback(async (
    audioFile: File,
    options: TranscodeOptions = {}
  ): Promise<TranscodeResult> => {
    const { onProgress, onError, metadata } = options
    
    try {
      setIsTranscoding(true)
      
      const ffmpeg = await loadFFmpeg()
      if (!ffmpeg) {
        const error = "无法加载音频转码器"
        onError?.(error)
        return { success: false, error }
      }

      const inputExtension = '.' + audioFile.name.split('.').pop()?.toLowerCase()
      const inputFileName = `input_${Date.now()}${inputExtension}`
      const outputFileName = `output_${Date.now()}.m4a`

      // Write input file to FFmpeg's virtual file system
      await ffmpeg.writeFile(inputFileName, await fetchFile(audioFile))

      // Set up progress listener (removed in finally to avoid stacking across batch transcodes)
      const handleProgress = ({ progress, time }: { progress: number; time: number }) => {
        const progressPercent = Math.round(progress * 100)
        onProgress?.(progressPercent, time)
      }
      ffmpeg.on('progress', handleProgress)

      try {
        // Build optional metadata args (only applied when user explicitly opts in)
        const metadataArgs: string[] = []
        if (metadata) {
          if (metadata.album) metadataArgs.push('-metadata', `album=${metadata.album}`)
          if (metadata.title) metadataArgs.push('-metadata', `title=${metadata.title}`)
          if (metadata.artist) metadataArgs.push('-metadata', `artist=${metadata.artist}`)
          if (metadata.date) metadataArgs.push('-metadata', `date=${metadata.date}`)
          if (metadata.track) metadataArgs.push('-metadata', `track=${metadata.track}`)
          if (metadata.disc) metadataArgs.push('-metadata', `disc=${metadata.disc}`)
          if (metadata.catalogNumber) {
            // MP4 muxer drops freeform custom tags unless use_metadata_tags is enabled
            metadataArgs.push('-movflags', 'use_metadata_tags', '-metadata', `CATALOGNUMBER=${metadata.catalogNumber}`)
          }
        }

        // Transcode audio to AAC
        await ffmpeg.exec([
          '-i', inputFileName,
          '-c:a', 'aac',
          '-b:a', '256k',
          '-map', '0',
          '-c:v', 'copy',
          ...metadataArgs,
          outputFileName
        ])
      } finally {
        ffmpeg.off('progress', handleProgress)
      }

      onProgress?.(100, 0)

      // Read the transcoded file
      const outputData = await ffmpeg.readFile(outputFileName)
      
      // Convert to File object
      const outputBlobPart = typeof outputData === 'string' ? outputData : new Uint8Array(outputData)
      const outputBlob = new Blob([outputBlobPart], { type: 'audio/mp4' })
      const outputFile = new File([outputBlob], audioFile.name.replace(/\.[^/.]+$/, '.m4a'), {
        type: 'audio/mp4'
      })

      // Clean up
      await ffmpeg.deleteFile(inputFileName)
      await ffmpeg.deleteFile(outputFileName)

      return { success: true, outputFile }
    } catch (error) {
      console.error("Transcoding error:", error)
      const errorMessage = "音频转码失败"
      onError?.(errorMessage)
      return { success: false, error: errorMessage }
    } finally {
      setIsTranscoding(false)
    }
  }, [loadFFmpeg])

  const isLosslessFile = useCallback((file: File): boolean => {
    const extension = '.' + file.name.split('.').pop()?.toLowerCase()
    return LOSSLESS_FORMATS.includes(extension)
  }, [])

  const getTranscodeFileName = useCallback((originalFile: File): string => {
    const baseName = originalFile.name.replace(/\.[^/.]+$/, '') // Remove extension
    return `${baseName}.m4a`
  }, [])

  return {
    loadFFmpeg,
    transcodeToAac,
    isLosslessFile,
    getTranscodeFileName,
    isLoading,
    isTranscoding,
    isLoaded
  }
}

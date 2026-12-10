import { type NextRequest, NextResponse } from "next/server"
import { validateToken, extractTokenFromHeader } from "@/lib/auth"
import { env } from "@/lib/env"
import { saveUploadedFile } from "@/lib/file-system"
import { recordUploadBinding } from "@/lib/discography/matcher"
import path from "path"

export async function POST(request: NextRequest) {
  try {
    // 验证认证
    const authHeader = request.headers.get("authorization")
    let token: string
    try {
      token = extractTokenFromHeader(authHeader)
    } catch {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    if (!token || !validateToken(token)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    // 解析表单数据
    const formData = await request.formData()
    const fileEntry = formData.get("file")
    const folderEntry = formData.get("folder")
    const folder = typeof folderEntry === "string" && folderEntry.trim() ? folderEntry : "/"
    const releaseSlugRaw = formData.get("releaseSlug")
    const releaseSlug =
      typeof releaseSlugRaw === "string" && releaseSlugRaw.trim().length > 0
        ? releaseSlugRaw.trim()
        : null

    if (!(fileEntry instanceof File)) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 })
    }
    const file = fileEntry

    // 验证文件类型 - 只接受 .m4a 和 .mp3 文件
    const lowerFileName = file.name.toLowerCase()
    if (!lowerFileName.endsWith(".m4a") && !lowerFileName.endsWith(".mp3")) {
      return NextResponse.json({ error: "Only .m4a and .mp3 files are allowed" }, { status: 400 })
    }

    const maxFileSizeMb = env.get("MAX_FILE_SIZE_MB")
    const maxFileSizeBytes = maxFileSizeMb * 1024 * 1024

    // 验证文件大小
    if (file.size > maxFileSizeBytes) {
      return NextResponse.json({ error: `File size exceeds ${maxFileSizeMb}MB limit` }, { status: 400 })
    }

    // 构建目标路径并校验安全边界
    if (folder.includes("..") || file.name.includes("..") || file.name.includes("/") || file.name.includes("\\")) {
      return NextResponse.json({ error: "Invalid folder or file name" }, { status: 400 })
    }
    const targetPath = path.join(folder, file.name)

    // 保存文件
    let success: boolean
    try {
      success = await saveUploadedFile(file, targetPath)
    } catch (saveErr) {
      if (saveErr instanceof Error && /outside|invalid|traversal/i.test(saveErr.message)) {
        return NextResponse.json({ error: "Invalid target path" }, { status: 400 })
      }
      throw saveErr
    }

    if (!success) {
      return NextResponse.json({ error: "Failed to save file" }, { status: 500 })
    }

    const bindingRecorded = releaseSlug ? recordUploadBinding(releaseSlug, folder) : false

    return NextResponse.json({
      success: true,
      message: "File uploaded successfully",
      fileName: file.name,
      fileSize: file.size,
      targetPath,
      releaseSlug,
      bindingRecorded,
    })
  } catch (error) {
    console.error("Upload error:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}

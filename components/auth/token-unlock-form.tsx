"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { AlertCircle } from "lucide-react"

interface TokenUnlockFormProps {
  onSuccess: (token: string) => void
  onCancel?: () => void
  inputId?: string
  label?: string
  placeholder?: string
  submitLabel?: string
}

export function TokenUnlockForm({
  onSuccess,
  onCancel,
  inputId = "unlock-auth-token",
  label,
  placeholder = "请输入认证令牌 (AUTH_TOKEN)",
  submitLabel = "验证并解锁",
}: TokenUnlockFormProps) {
  const [tokenInput, setTokenInput] = useState("")
  const [authError, setAuthError] = useState("")
  const [isVerifying, setIsVerifying] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanToken = tokenInput.trim()
    if (!cleanToken) {
      setAuthError("请输入认证令牌")
      return
    }
    setIsVerifying(true)
    setAuthError("")
    try {
      const res = await fetch("/api/auth/validate", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cleanToken}`,
        },
      })
      if (res.ok) {
        setTokenInput("")
        onSuccess(cleanToken)
      } else {
        setAuthError("认证令牌无效，请检查后重试")
      }
    } catch {
      setAuthError("验证失败，请检查网络连接")
    } finally {
      setIsVerifying(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="space-y-2">
        {label && <Label htmlFor={inputId}>{label}</Label>}
        <Input
          id={inputId}
          type="password"
          placeholder={placeholder}
          value={tokenInput}
          onChange={(e) => setTokenInput(e.target.value)}
          disabled={isVerifying}
          autoFocus
        />
      </div>
      {authError && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{authError}</AlertDescription>
        </Alert>
      )}
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            取消
          </Button>
        )}
        <Button type="submit" size="sm" disabled={isVerifying}>
          {isVerifying ? "验证中..." : submitLabel}
        </Button>
      </div>
    </form>
  )
}

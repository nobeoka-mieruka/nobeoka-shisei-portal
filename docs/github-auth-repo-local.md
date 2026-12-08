# GitHub 認証をこのリポジトリだけ gh に任せる設定案（未実施・管理者確認待ち）

2026-12-08 時点の状態（読み取りのみで確認）：
- gh には 2 アカウントがログイン済み。nobeoka-mieruka（このリポジトリの admin 権限、gh の既定）と agate0354-admin（このリポジトリは pull のみ）。
- Git の認証は、システム設定（C:/Program Files/Git/etc/gitconfig）の `credential.helper=manager`（Git Credential Manager）。GCM に保存されているのは agate0354-admin だけのため、通常の `git push` は 403 になる。
- これまでは、コマンドごとに `git -c credential.helper= -c "credential.helper=!gh auth git-credential" push` で回避していた。

## 方針
- **このリポジトリの `.git/config`（--local）だけ**を変更する。グローバル設定（~/.gitconfig）・システム設定・Windows 資格情報マネージャー・GCM に保存済みの資格情報は**変更しない**。
- 他のリポジトリ（株式会社あげっと等）は、これまでどおり GCM（agate0354-admin）を使う。
- worktree（.claude/wt-*）は本体の `.git/config` を共有するため、同じ設定が効く。

## 設定コマンド（管理者が確認後に実行。リポジトリのルート E:\nobeoka-gikai で）

```sh
# 1) github.com 向けの credential helper を、このリポジトリだけ「空にしてから gh を追加」する
#    （空文字の行で、システム設定の manager をこのURLについて無効にする）
git config --local --replace-all credential.https://github.com.helper ""
git config --local --add credential.https://github.com.helper "!gh auth git-credential"

# 2) 使うアカウントを固定する（gh は username に一致するアカウントのトークンを返す）
git config --local credential.https://github.com.username nobeoka-mieruka
```

## 確認方法
```sh
git config --local --get-all credential.https://github.com.helper   # "" と "!gh auth git-credential" の2行
git config --local --get credential.https://github.com.username     # nobeoka-mieruka
git ls-remote origin HEAD                                            # 認証エラーが出ないこと
git push --dry-run origin HEAD                                       # 403 にならないこと
```
他のリポジトリで `git config --show-origin --get-all credential.helper` を実行し、system の `manager` のままであることも確認する。

## 元に戻す方法
```sh
git config --local --unset-all credential.https://github.com.helper
git config --local --unset credential.https://github.com.username
```

## 注意
- gh の既定アカウントを `gh auth switch` で切り替えても、2) の username 指定により nobeoka-mieruka のトークンが使われる（gh の複数アカウント対応。gh が古い場合は `gh --version` で 2.40 以上を確認する）。
- GitHub Actions・Cloudflare Pages の連携には影響しない（ローカルの Git 設定のみ）。

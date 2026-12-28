# vui 前端部署手册

交付物为构建好的发布包，无需构建环境。包名 `fab-viewer-webui-<版本>.tar.gz`，
版本=`v{三级版本}-{git 短 sha}`（与应用版本指纹一致），如 `fab-viewer-webui-v1.0.0-d94d290.tar.gz`；
包内容：`index.html`、`assets/`、`app-config.json`、`logo.svg`。

**站点根**：发布包解压目录，nginx 配置的 `root` 指向它；下文 `<站点根>` 均指它，路径自定
（示例 `/var/www/fabviewer/webui`）。SM/TH 后端示例端口 `8091`/`8092`；nginx 在 Docker 里
跑则写 `host.docker.internal:<端口>`。

## 一、初始安装

### 步骤 1：解压并改运行时配置

```bash
mkdir -p <站点根>
tar -xf fab-viewer-webui-<版本>.tar.gz -C <站点根>   # zip 包用 unzip
ls <站点根>                                          # 四件齐全
```

编辑 `<站点根>/app-config.json`，两个服务 `host` 改为 `same-origin`（接口经本 nginx 反代；**现场必改**）：

```json
{
  "globalHost": "",
  "globalTimeout": 0,
  "services": {
    "security-management": { "host": "same-origin", "timeout": 0 },
    "telemetry-hub":       { "host": "same-origin", "timeout": 0 }
  }
}
```

> 直连后端则 `host` 填后端地址（后端 CORS 白名单须放行页面来源）；调大 `timeout`（毫秒，0=内置 30s）时 nginx 对应 `proxy_read_timeout` 同步调大。

### 步骤 2：配置并启动 nginx

按【三、nginx 配置】落一个 server 块，然后：

```bash
nginx -t && nginx -s reload    # Docker：docker exec <容器> nginx -t && docker exec <容器> nginx -s reload
```

### 步骤 3：验收

```bash
b=http://127.0.0.1                                              # 换成实际入口
curl -si $b/ | head -1                                          # 200
curl -s -o /dev/null -w '%{http_code}\n' $b/security-management/healthz   # 200
curl -s -o /dev/null -w '%{http_code}\n' $b/telemetry-hub/healthz         # 200
curl -s -o /dev/null -w '%{http_code}\n' $b/assets/nope.js      # 404（缺失资源不回落）
curl -s $b/telemetry-hub/api/v1/sys_misc/env/list               # 401 = 已到达后端
```

浏览器：打开入口能登录，Network 里接口均为同源相对路径。

## 二、升级安装

### 步骤 1：备份现场配置

```bash
cp <站点根>/app-config.json /tmp/app-config.json.bak   # 现场必改件，不备份会被包内默认值覆盖
```

### 步骤 2：替换产物

```bash
# 方式一：清空解压，再还原配置
rm -rf <站点根>/* && tar -xf fab-viewer-webui-<版本>.tar.gz -C <站点根>
cp /tmp/app-config.json.bak <站点根>/app-config.json

# 方式二：rsync 增量，排除项自动保住配置
rsync -a --delete --exclude='/app-config.json' <新包解压目录>/ <站点根>/
```

nginx 不用重载，文件即改即生效。

### 步骤 3：验收

同初始安装步骤 3；另看头像悬停版本指纹 = 本次交付版本。

回滚：换回旧包重跑步骤 1→2。

## 三、nginx 配置

### 全新配置

`/etc/nginx/conf.d/fabviewer.conf`：

```nginx
server {
    listen 80;
    server_name _;

    # 接口反代（proxy_pass 尾斜杠 = 剥前缀）
    location /security-management/ {
        proxy_pass http://127.0.0.1:8091/;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 30s;
    }
    location /telemetry-hub/ {
        proxy_pass http://127.0.0.1:8092/;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 30s;
    }

    # 前端静态站点（SPA：深链回落 index.html）
    root  <站点根>;
    index index.html;

    gzip on;
    gzip_comp_level 5;
    gzip_min_length 1024;
    gzip_vary on;
    gzip_types text/plain text/css text/javascript application/javascript application/json image/svg+xml;

    location = /index.html      { add_header Cache-Control "no-cache" always; }
    location = /app-config.json { add_header Cache-Control "no-cache" always; }
    location /assets/ {
        add_header Cache-Control "public, max-age=31536000, immutable";
        try_files $uri =404;
    }
    location / { try_files $uri $uri/ /index.html; }
}
```

### 原有配置追加

已有 nginx 在跑别的站点时不动原配置：把上面 server 块存成 conf.d 下**新文件**，
`listen` 换空闲端口（如 8080）或用 `server_name <域名>` 分流，然后 `nginx -t && nginx -s reload`。

> 本站须独占 `location /` 做深链回落，不要塞进已有 server 块。

Docker 形态：server 块挂 `/etc/nginx/conf.d/default.conf`、站点根挂 `/usr/share/nginx/html`（`:ro`），
`proxy_pass` 写 `host.docker.internal:<端口>`；Linux 须 `extra_hosts: ["host.docker.internal:host-gateway"]`
且后端不能只绑 `127.0.0.1`（改绑 0.0.0.0 配防火墙，或与 nginx 同 compose 网络直连）。

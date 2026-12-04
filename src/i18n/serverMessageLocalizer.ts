import { getActiveLocale, type AppLocale } from './translations';

type LocalizedTextMap = Record<AppLocale, string>;

interface ServerMessageRule {
  pattern: RegExp;
  translate: (m: RegExpMatchArray, locale: AppLocale) => string;
}

function pick(locale: AppLocale, map: LocalizedTextMap): string {
  return map[locale] ?? map.en;
}

const RULES: ServerMessageRule[] = [
  // Video Link Importer stages & errors (server/videoLinks.ts)
  {
    pattern: /^Video dimuat cepat dari cache sesi$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Video dimuat cepat dari cache sesi',
        en: 'Video loaded fast from session cache',
        es: 'Video cargado rápido desde la caché de sesión',
        pt: 'Vídeo carregado rápido do cache da sessão',
        fr: 'Vidéo chargée rapidement depuis le cache de session',
        ja: 'セッションキャッシュから動画を高速読み込みしました',
        ko: '세션 캐시에서 동영상을 빠르게 불러왔습니다',
        zh: '已从会话缓存快速加载视频',
      }),
  },
  {
    pattern: /^Menyiapkan unduhan (.+?)…$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Menyiapkan unduhan ${m[1]}…`,
        en: `Preparing ${m[1]} download…`,
        es: `Preparando descarga de ${m[1]}…`,
        pt: `Preparando download de ${m[1]}…`,
        fr: `Préparation du téléchargement ${m[1]}…`,
        ja: `${m[1]}のダウンロードを準備中…`,
        ko: `${m[1]} 다운로드 준비 중…`,
        zh: `正在准备下载 ${m[1]}…`,
      }),
  },
  {
    pattern: /^Mengunduh stream langsung \((.+)\)…$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Mengunduh stream langsung (${m[1]})…`,
        en: `Downloading direct stream (${m[1]})…`,
        es: `Descargando transmisión directa (${m[1]})…`,
        pt: `Baixando stream direto (${m[1]})…`,
        fr: `Téléchargement du flux direct (${m[1]})…`,
        ja: `ダイレクトストリームをダウンロード中 (${m[1]})…`,
        ko: `직접 스트림 다운로드 중 (${m[1]})…`,
        zh: `正在下载直链流 (${m[1]})…`,
      }),
  },
  {
    pattern: /^Mengunduh file video langsung…$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Mengunduh file video langsung…',
        en: 'Downloading direct video file…',
        es: 'Descargando archivo de video directo…',
        pt: 'Baixando arquivo de vídeo direto…',
        fr: 'Téléchargement du fichier vidéo direct…',
        ja: '動画ファイルを直接ダウンロード中…',
        ko: '동영상 파일 직접 다운로드 중…',
        zh: '正在直接下载视频文件…',
      }),
  },
  {
    pattern: /^Memasang engine link \(yt-dlp\) otomatis…$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Memasang engine link (yt-dlp) otomatis…',
        en: 'Installing link engine (yt-dlp) automatically…',
        es: 'Instalando motor de enlaces (yt-dlp) automáticamente…',
        pt: 'Instalando motor de links (yt-dlp) automaticamente…',
        fr: 'Installation automatique du moteur de liens (yt-dlp)…',
        ja: 'リンクエンジン (yt-dlp) を自動インストール中…',
        ko: '링크 엔진 (yt-dlp) 자동 설치 중…',
        zh: '正在自动安装链接引擎 (yt-dlp)…',
      }),
  },
  {
    pattern: /^Video siap dimuat ke Studio$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Video siap dimuat ke Studio',
        en: 'Video ready to load into Studio',
        es: 'Video listo para cargar en el Estudio',
        pt: 'Vídeo pronto para carregar no Estúdio',
        fr: 'Vidéo prête à charger dans le Studio',
        ja: 'スタジオへ読み込む準備が完了しました',
        ko: '스튜디오로 불러올 동영상이 준비되었습니다',
        zh: '视频已就绪，可加载至工作台',
      }),
  },
  {
    pattern: /^Unduhan dibatalkan(?:\s+oleh pengguna)?\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Unduhan dibatalkan oleh pengguna.',
        en: 'Download cancelled by user.',
        es: 'Descarga cancelada por el usuario.',
        pt: 'Download cancelado pelo usuário.',
        fr: "Téléchargement annulé par l'utilisateur.",
        ja: 'ユーザーによってダウンロードがキャンセルされました。',
        ko: '사용자가 다운로드를 취소했습니다.',
        zh: '下载已被用户取消。',
      }),
  },
  {
    pattern: /^Gagal mengunduh link$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Gagal mengunduh link',
        en: 'Failed to download link',
        es: 'Error al descargar el enlace',
        pt: 'Falha ao baixar o link',
        fr: 'Échec du téléchargement du lien',
        ja: 'リンクのダウンロードに失敗しました',
        ko: '링크 다운로드에 실패했습니다',
        zh: '链接下载失败',
      }),
  },
  {
    pattern: /^Waktu unduhan habis \(lebih dari 5 menit\)\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Waktu unduhan habis (lebih dari 5 menit).',
        en: 'Download timed out (exceeded 5 minutes).',
        es: 'Tiempo de descarga agotado (más de 5 minutos).',
        pt: 'Tempo limite de download excedido (mais de 5 minutos).',
        fr: 'Délai de téléchargement expiré (plus de 5 minutes).',
        ja: 'ダウンロードがタイムアウトしました（5分超過）。',
        ko: '다운로드 시간이 초과되었습니다 (5분 초과).',
        zh: '下载超时（超过 5 分钟）。',
      }),
  },
  {
    pattern: /^Link video tidak boleh kosong\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Link video tidak boleh kosong.',
        en: 'Video link cannot be empty.',
        es: 'El enlace de video no puede estar vacío.',
        pt: 'O link do vídeo não pode estar vazio.',
        fr: 'Le lien vidéo ne peut pas être vide.',
        ja: '動画リンクを入力してください。',
        ko: '동영상 링크를 비워둘 수 없습니다.',
        zh: '视频链接不能为空。',
      }),
  },
  {
    pattern: /^Link video tidak valid\..*$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Link video tidak valid. Gunakan link YouTube, TikTok, Instagram, Facebook, X, atau link video publik.',
        en: 'Invalid video link. Use a valid YouTube, TikTok, Instagram, Facebook, X, or public video URL.',
        es: 'Enlace de video no válido. Usa una URL pública de YouTube, TikTok, Instagram, Facebook, X o video.',
        pt: 'Link de vídeo inválido. Use uma URL pública do YouTube, TikTok, Instagram, Facebook, X ou vídeo.',
        fr: 'Lien vidéo invalide. Utilisez une URL publique YouTube, TikTok, Instagram, Facebook, X ou vidéo.',
        ja: '無効な動画リンクです。YouTube、TikTok、Instagram、Facebook、X などの公開URLを使用してください。',
        ko: '유효하지 않은 동영상 링크입니다. YouTube, TikTok, Instagram, Facebook, X 또는 공개 동영상 URL을 사용하세요.',
        zh: '无效的视频链接。请使用有效的 YouTube、TikTok、Instagram、Facebook、X 或公开视频链接。',
      }),
  },
  {
    pattern: /^yt-dlp keluar dengan kode ([^.]+)\..*$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `yt-dlp keluar dengan kode ${m[1]}. Video mungkin privat atau butuh login.`,
        en: `yt-dlp exited with code ${m[1]}. The video may be private or require sign-in.`,
        es: `yt-dlp salió con el código ${m[1]}. El video puede ser privado o requerir inicio de sesión.`,
        pt: `yt-dlp saiu com o código ${m[1]}. O vídeo pode ser privado ou exigir login.`,
        fr: `yt-dlp s'est arrêté avec le code ${m[1]}. La vidéo est peut-être privée ou requiert une connexion.`,
        ja: `yt-dlp がコード ${m[1]} で終了しました。動画が非公開またはログインが必要な可能性があります。`,
        ko: `yt-dlp가 코드 ${m[1]}(으)로 종료되었습니다. 비공개 동영상이거나 로그인이 필요할 수 있습니다.`,
        zh: `yt-dlp 退出代码 ${m[1]}。该视频可能为私密视频或需要登录。`,
      }),
  },
  {
    pattern: /^Isi cookies\.txt tidak boleh kosong.*$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Isi cookies.txt tidak boleh kosong atau lebih dari 256 KB.',
        en: 'cookies.txt cannot be empty or larger than 256 KB.',
        es: 'cookies.txt no puede estar vacío ni superar 256 KB.',
        pt: 'cookies.txt não pode estar vazio nem exceder 256 KB.',
        fr: 'cookies.txt ne peut pas être vide ni dépasser 256 Ko.',
        ja: 'cookies.txt は空または 256 KB 超にできません。',
        ko: 'cookies.txt는 비어 있거나 256 KB를 초과할 수 없습니다.',
        zh: 'cookies.txt 不能为空或超过 256 KB。',
      }),
  },
  {
    pattern: /^Format cookies tidak valid\..*$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Format cookies tidak valid. Ekspor file cookies.txt (format Netscape) dari ekstensi browser terlebih dahulu.',
        en: 'Invalid cookies format. Export a Netscape-format cookies.txt file from your browser extension first.',
        es: 'Formato de cookies no válido. Exporta primero cookies.txt en formato Netscape desde tu navegador.',
        pt: 'Formato de cookies inválido. Exporte primeiro um cookies.txt no formato Netscape da extensão do navegador.',
        fr: 'Format de cookies invalide. Exportez d’abord un fichier cookies.txt au format Netscape.',
        ja: 'Cookie 形式が無効です。まずブラウザ拡張機能から Netscape 形式の cookies.txt をエクスポートしてください。',
        ko: '쿠키 형식이 올바르지 않습니다. 먼저 브라우저 확장에서 Netscape 형식의 cookies.txt를 내보내세요.',
        zh: 'Cookies 格式无效。请先从浏览器扩展导出 Netscape 格式的 cookies.txt 文件。',
      }),
  },
  {
    pattern: /^Unduhan langsung dari platform eksternal tidak didukung di runtime serverless.*$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Unduhan langsung dari platform eksternal tidak didukung di runtime serverless read-only. Unggah file video lokal atau gunakan Paijo Clip Desktop.',
        en: 'Direct downloads from external platforms are not supported in the read-only serverless runtime. Upload a local video file or use Paijo Clip Desktop.',
        es: 'Las descargas directas de plataformas externas no están soportadas en el servidor serverless de solo lectura. Sube un archivo local o usa Paijo Clip Desktop.',
        pt: 'Downloads diretos de plataformas externas não são suportados no servidor serverless somente leitura. Envie um vídeo local ou use o Paijo Clip Desktop.',
        fr: 'Les téléchargements directs depuis des plateformes externes ne sont pas pris en charge en mode serverless. Importez un fichier local ou utilisez Paijo Clip Desktop.',
        ja: '読み取り専用のサーバーレス環境では外部プラットフォームからの直接ダウンロードに対応していません。ローカル動画をアップロードするか Paijo Clip Desktop をご利用ください。',
        ko: '읽기 전용 서버리스 환경에서는 외부 플랫폼 직접 다운로드가 지원되지 않습니다. 로컬 동영상을 업로드하거나 Paijo Clip Desktop을 사용하세요.',
        zh: '只读无服务器环境不支持从外部平台直接下载。请上传本地视频或使用 Paijo Clip 桌面版。',
      }),
  },

  // GGUF & Local LLM Runtime (server/localLlmRuntime.ts)
  {
    pattern: /^Model Qwen2\.5:3B GGUF belum terpasang\..*$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Model Qwen2.5:3B GGUF belum terpasang. Unduh terlebih dahulu.',
        en: 'Qwen2.5:3B GGUF model is not installed yet. Download it first.',
        es: 'El modelo Qwen2.5:3B GGUF aún no está instalado. Descárgalo primero.',
        pt: 'O modelo Qwen2.5:3B GGUF ainda não está instalado. Baixe-o primeiro.',
        fr: "Le modèle Qwen2.5:3B GGUF n'est pas encore installé. Téléchargez-le d'abord.",
        ja: 'Qwen2.5:3B GGUF モデルが未インストールです。先にダウンロードしてください。',
        ko: 'Qwen2.5:3B GGUF 모델이 아직 설치되지 않았습니다. 먼저 다운로드하세요.',
        zh: '尚未安装 Qwen2.5:3B GGUF 模型，请先下载。',
      }),
  },
  {
    pattern: /^Mesin llama-server belum terpasang\..*$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Mesin llama-server belum terpasang. Jalankan pengunduhan paket Qwen2.5:3B mandiri.',
        en: 'llama-server engine is not installed yet. Run the standalone Qwen2.5:3B bundle download.',
        es: 'El motor llama-server aún no está instalado. Ejecuta la descarga del paquete Qwen2.5:3B.',
        pt: 'O motor llama-server ainda não está instalado. Execute o download do pacote Qwen2.5:3B.',
        fr: "Le moteur llama-server n'est pas encore installé. Lancez le téléchargement du pack Qwen2.5:3B.",
        ja: 'llama-server エンジンが未インストールです。スタンドアロン Qwen2.5:3B パッケージをダウンロードしてください。',
        ko: 'llama-server 엔진이 아직 설치되지 않았습니다. 독립형 Qwen2.5:3B 번들을 다운로드하세요.',
        zh: '尚未安装 llama-server 引擎，请下载独立版 Qwen2.5:3B 模型包。',
      }),
  },
  {
    pattern: /^Path target bukan berkas GGUF reguler\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Path target bukan berkas GGUF reguler.',
        en: 'Target path is not a regular GGUF file.',
        es: 'La ruta de destino no es un archivo GGUF regular.',
        pt: 'O caminho de destino não é um arquivo GGUF regular.',
        fr: "Le chemin cible n'est pas un fichier GGUF valide.",
        ja: '対象パスは通常の GGUF ファイルではありません。',
        ko: '대상 경로가 일반 GGUF 파일이 아닙니다.',
        zh: '目标路径不是常规 GGUF 文件。',
      }),
  },
  {
    pattern: /^Ukuran berkas GGUF tidak lengkap \(([^)]+)\)\.?$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Ukuran berkas GGUF tidak lengkap (${m[1]}).`,
        en: `GGUF file size is incomplete (${m[1]}).`,
        es: `El tamaño del archivo GGUF está incompleto (${m[1]}).`,
        pt: `O tamanho do arquivo GGUF está incompleto (${m[1]}).`,
        fr: `La taille du fichier GGUF est incomplète (${m[1]}).`,
        ja: `GGUF ファイルサイズが不完全です (${m[1]})。`,
        ko: `GGUF 파일 크기가 불완전합니다 (${m[1]}).`,
        zh: `GGUF 文件大小不完整 (${m[1]})。`,
      }),
  },
  {
    pattern: /^Header magic GGUF tidak valid.*$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Header magic GGUF tidak valid (bukan berkas GGUF yang sah).',
        en: 'Invalid GGUF magic header (not a valid GGUF file).',
        es: 'Cabecera mágica GGUF inválida (no es un archivo GGUF válido).',
        pt: 'Cabeçalho mágico GGUF inválido (não é um arquivo GGUF válido).',
        fr: 'En-tête magique GGUF invalide (fichier GGUF non valide).',
        ja: '無効な GGUF マジックヘッダーです（有効な GGUF ファイルではありません）。',
        ko: '잘못된 GGUF 매직 헤더입니다 (올바른 GGUF 파일이 아님).',
        zh: '无效的 GGUF 魔数头（不是合法的 GGUF 文件）。',
      }),
  },
  {
    pattern: /^Versi format GGUF tidak didukung \(([^)]+)\)\.?$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Versi format GGUF tidak didukung (${m[1]}).`,
        en: `Unsupported GGUF format version (${m[1]}).`,
        es: `Versión de formato GGUF no compatible (${m[1]}).`,
        pt: `Versão de formato GGUF não suportada (${m[1]}).`,
        fr: `Version de format GGUF non prise en charge (${m[1]}).`,
        ja: `未対応の GGUF フォーマットバージョンです (${m[1]})。`,
        ko: `지원되지 않는 GGUF 형식 버전입니다 (${m[1]}).`,
        zh: `不支持的 GGUF 格式版本 (${m[1]})。`,
      }),
  },
  {
    pattern: /^Metadata tensor atau key-value header GGUF korup\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Metadata tensor atau key-value header GGUF korup.',
        en: 'GGUF tensor metadata or key-value header is corrupted.',
        es: 'Los metadatos de tensores o la cabecera GGUF están dañados.',
        pt: 'Os metadados de tensor ou o cabeçalho GGUF estão corrompidos.',
        fr: "Les métadonnées de tenseur ou l'en-tête GGUF sont corrompus.",
        ja: 'GGUF テンソルメタデータまたはキー値ヘッダーが破損しています。',
        ko: 'GGUF 텐서 메타데이터 또는 키-값 헤더가 손상되었습니다.',
        zh: 'GGUF 张量元数据或键值头已损坏。',
      }),
  },
  {
    pattern: /^Akselerasi GPU aktif:\s*(.+?)\s*\(([^·]+)·\s*(\d+)\s*layer offload\) siap digunakan(?: untuk naskah lokal)?\.?$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Akselerasi GPU aktif: ${m[1]} (${m[2].trim()} · ${m[3]} layer offload) siap digunakan untuk naskah lokal.`,
        en: `GPU acceleration active: ${m[1]} (${m[2].trim()} · ${m[3]} layers offloaded) ready for local scripts.`,
        es: `Aceleración GPU activa: ${m[1]} (${m[2].trim()} · ${m[3]} capas descargadas) lista para guiones locales.`,
        pt: `Aceleração de GPU ativa: ${m[1]} (${m[2].trim()} · ${m[3]} camadas alocadas) pronta para roteiros locais.`,
        fr: `Accélération GPU active : ${m[1]} (${m[2].trim()} · ${m[3]} couches déchargées) prête pour les scripts locaux.`,
        ja: `GPU アクセラレーション有効: ${m[1]} (${m[2].trim()} · ${m[3]} レイヤーオフロード) ローカル台本生成の準備完了。`,
        ko: `GPU 가속 활성: ${m[1]} (${m[2].trim()} · ${m[3]} 레이어 오프로드) 로컬 대본 생성 준비 완료.`,
        zh: `GPU 加速已启用：${m[1]} (${m[2].trim()} · 已卸载 ${m[3]} 层) 可用于本地脚本生成。`,
      }),
  },
  {
    pattern: /^Perangkat tidak memiliki GPU akselerasi terpisah; sistem otomatis mengoptimalkan (\d+)\/(\d+) thread.*$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Perangkat tidak memiliki GPU akselerasi terpisah; sistem otomatis mengoptimalkan ${m[1]}/${m[2]} thread CPU untuk pemrosesan lokal.`,
        en: `No dedicated accelerator GPU detected; automatically tuned ${m[1]}/${m[2]} CPU threads for local processing.`,
        es: `No se detectó GPU dedicada; se optimizaron automáticamente ${m[1]}/${m[2]} hilos de CPU para procesamiento local.`,
        pt: `Nenhuma GPU dedicada detectada; otimizados automaticamente ${m[1]}/${m[2]} threads de CPU para processamento local.`,
        fr: `Aucun GPU dédié détecté ; ${m[1]}/${m[2]} threads CPU optimisés automatiquement pour le traitement local.`,
        ja: `専用 GPU が検出されないため、ローカル処理用に ${m[1]}/${m[2]} CPU スレッドを自動最適化しました。`,
        ko: `전용 GPU가 감지되지 않아 로컬 처리를 위해 ${m[1]}/${m[2]} CPU 스레드를 자동 최적화했습니다.`,
        zh: `未检测到独立加速 GPU；已自动优化 ${m[1]}/${m[2]} 个 CPU 线程用于本地处理。`,
      }),
  },
  {
    pattern: /^GPU (.+?) terdeteksi, namun runtime llama-server GPU \(([^)]+)\) belum terpasang\..*$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `GPU ${m[1]} terdeteksi, namun runtime llama-server GPU (${m[2]}) belum terpasang. Klik Optimalkan Hardware untuk mengunduh build GPU.`,
        en: `GPU ${m[1]} detected, but the GPU llama-server runtime (${m[2]}) is not installed yet. Click Optimize Hardware to download the GPU build.`,
        es: `GPU ${m[1]} detectada, pero falta el runtime llama-server GPU (${m[2]}). Haz clic en Optimizar Hardware para descargarlo.`,
        pt: `GPU ${m[1]} detectada, mas o runtime llama-server GPU (${m[2]}) ainda não foi instalado. Clique em Otimizar Hardware para baixar.`,
        fr: `GPU ${m[1]} détecté, mais le runtime llama-server GPU (${m[2]}) n'est pas installé. Cliquez sur Optimiser le matériel pour le télécharger.`,
        ja: `GPU ${m[1]} を検出しましたが、GPU 版 llama-server ランタイム (${m[2]}) が未導入です。「ハードウェア最適化」をクリックしてください。`,
        ko: `GPU ${m[1]}이(가) 감지되었으나 GPU용 llama-server 런타임(${m[2]})이 설치되지 않았습니다. 하드웨어 최적화를 클릭해 다운로드하세요.`,
        zh: `检测到 GPU ${m[1]}，但尚未安装 GPU 版 llama-server 运行时 (${m[2]})。请点击“优化硬件”进行下载。`,
      }),
  },
  {
    pattern: /^GPU (.+?) terdeteksi, namun binary llama-server saat ini hanya berjalan CPU-only.*$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `GPU ${m[1]} terdeteksi, namun binary llama-server saat ini hanya berjalan CPU-only atau driver belum merespons.`,
        en: `GPU ${m[1]} detected, but the current llama-server binary is CPU-only or Vulkan/CUDA/ROCm drivers did not respond.`,
        es: `GPU ${m[1]} detectada, pero el binario llama-server actual solo usa CPU o los drivers GPU no respondieron.`,
        pt: `GPU ${m[1]} detectada, mas o binário llama-server atual é apenas CPU ou os drivers GPU não responderam.`,
        fr: `GPU ${m[1]} détecté, mais le binaire llama-server actuel est CPU uniquement ou les pilotes GPU n'ont pas répondu.`,
        ja: `GPU ${m[1]} を検出しましたが、現在の llama-server は CPU 専用か GPU ドライバが応答していません。`,
        ko: `GPU ${m[1]}이(가) 감지되었으나 현재 llama-server가 CPU 전용이거나 GPU 드라이버가 응답하지 않습니다.`,
        zh: `检测到 GPU ${m[1]}，但当前 llama-server 仅支持 CPU 或 GPU 驱动未响应。`,
      }),
  },
  {
    pattern: /^GPU (.+?) memiliki VRAM terbatas.*$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `GPU ${m[1]} memiliki VRAM terbatas untuk model saat ini; sistem mengoptimalkan thread CPU dan mode hybrid aman.`,
        en: `GPU ${m[1]} has limited VRAM for the current model; tuned safe CPU threads and hybrid memory mode.`,
        es: `La GPU ${m[1]} tiene VRAM limitada para el modelo actual; se ajustaron los hilos de CPU y modo híbrido seguro.`,
        pt: `A GPU ${m[1]} tem VRAM limitada para o modelo atual; threads de CPU e modo híbrido seguro otimizados.`,
        fr: `Le GPU ${m[1]} dispose d'une VRAM limitée pour ce modèle ; threads CPU et mode hybride sécurisé optimisés.`,
        ja: `GPU ${m[1]} は現在のモデルに対して VRAM が限られているため、安全な CPU スレッドとハイブリッドモードに最適化しました。`,
        ko: `GPU ${m[1]}의 VRAM이 현재 모델에 비해 제한적이어서 안전한 CPU 스레드 및 하이브리드 모드로 최적화했습니다.`,
        zh: `GPU ${m[1]} 显存有限，已自动优化安全的 CPU 线程数和混合内存模式。`,
      }),
  },
  {
    pattern: /^Mode Web Serverless hanya mendukung Cloud AI\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Mode Web Serverless hanya mendukung Cloud AI.',
        en: 'Serverless Web mode only supports Cloud AI.',
        es: 'El modo Web Serverless solo admite Cloud AI.',
        pt: 'O modo Web Serverless suporta apenas Cloud AI.',
        fr: 'Le mode Web Serverless prend uniquement en charge Cloud AI.',
        ja: 'サーバーレス Web モードはクラウド AI のみ対応しています。',
        ko: '서버리스 웹 모드는 클라우드 AI만 지원합니다.',
        zh: '无服务器网页模式仅支持云端 AI。',
      }),
  },
  {
    pattern: /^Jalankan di aplikasi Desktop untuk memverifikasi runtime Qwen2\.5 lokal\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Jalankan di aplikasi Desktop untuk memverifikasi runtime Qwen2.5 lokal.',
        en: 'Run in the Desktop app to verify the local Qwen2.5 runtime.',
        es: 'Ejecuta en la app de Escritorio para verificar el runtime local de Qwen2.5.',
        pt: 'Execute no aplicativo Desktop para verificar o runtime local do Qwen2.5.',
        fr: "Exécutez dans l'application Bureau pour vérifier le runtime local Qwen2.5.",
        ja: 'デスクトップアプリで実行してローカル Qwen2.5 ランタイムを検証してください。',
        ko: '로컬 Qwen2.5 런타임을 확인하려면 데스크톱 앱에서 실행하세요.',
        zh: '请在桌面应用中运行以验证本地 Qwen2.5 运行时。',
      }),
  },
  {
    pattern: /^Lingkungan serverless Web: AI lokal hanya tersedia di aplikasi Desktop\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Lingkungan serverless Web: AI lokal hanya tersedia di aplikasi Desktop.',
        en: 'Serverless Web environment: Local AI is only available in the Desktop app.',
        es: 'Entorno Web serverless: la IA local solo está disponible en la app de Escritorio.',
        pt: 'Ambiente Web serverless: a IA local está disponível apenas no app Desktop.',
        fr: "Environnement Web serverless : l'IA locale est uniquement disponible dans l'app Bureau.",
        ja: 'サーバーレス Web 環境: ローカル AI はデスクトップアプリでのみ利用可能です。',
        ko: '서버리스 웹 환경: 로컬 AI는 데스크톱 앱에서만 사용할 수 있습니다.',
        zh: '无服务器网页环境：本地 AI 仅在桌面应用中可用。',
      }),
  },
  {
    pattern: /^Topik atau prompt video AI tidak boleh kosong\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Topik atau prompt video AI tidak boleh kosong.',
        en: 'AI video topic or prompt cannot be empty.',
        es: 'El tema o prompt del video IA no puede estar vacío.',
        pt: 'O tema ou prompt do vídeo IA não pode estar vazio.',
        fr: 'Le sujet ou prompt de la vidéo IA ne peut pas être vide.',
        ja: 'AI動画のトピックまたはプロンプトを入力してください。',
        ko: 'AI 동영상 주제 또는 프롬프트를 비워둘 수 없습니다.',
        zh: 'AI 视频主题或提示词不能为空。',
      }),
  },
  {
    pattern: /^Prompt terlalu pendek \(minimal 3 karakter\)\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Prompt terlalu pendek (minimal 3 karakter).',
        en: 'Prompt is too short (minimum 3 characters).',
        es: 'El prompt es demasiado corto (mínimo 3 caracteres).',
        pt: 'O prompt é muito curto (mínimo de 3 caracteres).',
        fr: 'Le prompt est trop court (minimum 3 caractères).',
        ja: 'プロンプトが短すぎます（3文字以上）。',
        ko: '프롬프트가 너무 짧습니다 (최소 3자).',
        zh: '提示词过短（至少 3 个字符）。',
      }),
  },
  {
    pattern: /^Prompt terlalu panjang \(maksimal 1200 karakter\)\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Prompt terlalu panjang (maksimal 1200 karakter).',
        en: 'Prompt is too long (maximum 1200 characters).',
        es: 'El prompt es demasiado largo (máximo 1200 caracteres).',
        pt: 'O prompt é muito longo (máximo de 1200 caracteres).',
        fr: 'Le prompt est trop long (maximum 1200 caractères).',
        ja: 'プロンプトが長すぎます（最大 1200 文字）。',
        ko: '프롬프트가 너무 깁니다 (최대 1200자).',
        zh: '提示词过长（最多 1200 个字符）。',
      }),
  },

  // AI Highlight & Compilation Reasons (server/localAi.ts)
  {
    pattern: /^Sesuai fokus "([^"]+)"\.$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Sesuai fokus "${m[1]}".`,
        en: `Matches focus "${m[1]}".`,
        es: `Coincide con el enfoque "${m[1]}".`,
        pt: `Corresponde ao foco "${m[1]}".`,
        fr: `Correspond au focus « ${m[1]} ».`,
        ja: `フォーカス「${m[1]}」に一致。`,
        ko: `포커스 "${m[1]}"와(과) 일치.`,
        zh: `符合焦点主题“${m[1]}”。`,
      }),
  },
  {
    pattern: /^Bagian paling sering diputar ulang \((\d+)%\)\.$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Bagian paling sering diputar ulang (${m[1]}%).`,
        en: `Most replayed segment (${m[1]}%).`,
        es: `Segmento más repetido (${m[1]}%).`,
        pt: `Trecho mais reproduzido (${m[1]}%).`,
        fr: `Segment le plus rejoué (${m[1]}%).`,
        ja: `最も多くリプレイされた区間 (${m[1]}%)。`,
        ko: `가장 많이 다시 재생된 구간 (${m[1]}%).`,
        zh: `观众重播率最高片段 (${m[1]}%)。`,
      }),
  },
  {
    pattern: /^Lonjakan emosi dramatis dari hening ke klimaks suara\.$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Lonjakan emosi dramatis dari hening ke klimaks suara.',
        en: 'Dramatic energy surge from silence into vocal climax.',
        es: 'Subida dramática de energía desde el silencio hasta el clímax vocal.',
        pt: 'Salto dramático de energia do silêncio ao clímax vocal.',
        fr: "Montée dramatique d'énergie du silence vers le pic vocal.",
        ja: '静寂から声のクライマックスへのドラマチックな盛り上がり。',
        ko: '정적에서 음성 클라이맥스로 이어지는 극적인 에너지 상승.',
        zh: '从安静骤升至人声高潮的戏剧性情绪爆发。',
      }),
  },
  {
    pattern: /^Lonjakan energi audio\/vokal tinggi\.$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Lonjakan energi audio/vokal tinggi.',
        en: 'High audio/vocal energy spike.',
        es: 'Alto pico de energía de audio/voz.',
        pt: 'Pico elevado de energia de áudio/voz.',
        fr: 'Pic élevé d’énergie audio/vocale.',
        ja: '高い音声・ボーカルエネルギーの急上昇。',
        ko: '높은 오디오/보컬 에너지 급상승.',
        zh: '高强度音频/人声能量峰值。',
      }),
  },
  {
    pattern: /^Memiliki hook pembuka kuat & alur utuh\.$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Memiliki hook pembuka kuat & alur utuh.',
        en: 'Strong opening hook & complete narrative arc.',
        es: 'Gancho inicial fuerte y arco narrativo completo.',
        pt: 'Gancho inicial forte e arco narrativo completo.',
        fr: 'Accroche d’ouverture forte et récit complet.',
        ja: '強力な冒頭フックと完結したストーリー構成。',
        ko: '강력한 오프닝 훅과 완성도 높은 전개.',
        zh: '强力开头钩子与完整叙事节奏。',
      }),
  },
  {
    pattern: /^Segmen padat dengan penutup kalimat bersih \(AI Lokal\)\.$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Segmen padat dengan penutup kalimat bersih (AI Lokal).',
        en: 'Tight segment with clean sentence ending (Local AI).',
        es: 'Segmento compacto con cierre de frase limpio (IA Local).',
        pt: 'Segmento enxuto com fechamento de frase limpo (IA Local).',
        fr: 'Segment dense avec fin de phrase nette (IA Locale).',
        ja: '文末がきれいに収まる凝縮セグメント（ローカル AI）。',
        ko: '깔끔한 문장 마무리를 갖춘 밀도 높은 구간 (로컬 AI).',
        zh: '语句收尾干净的紧凑片段（本地 AI）。',
      }),
  },
  {
    pattern: /^Dipilih persis sesuai rentang waktu fokus \(([^)]+)\).*$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Dipilih persis sesuai rentang waktu fokus (${m[1]}), tanpa dibatasi aturan durasi default.`,
        en: `Selected strictly within focus time range (${m[1]}), bypassing default duration limits.`,
        es: `Seleccionado exactamente según el rango temporal indicado (${m[1]}), sin límites por defecto.`,
        pt: `Selecionado exatamente conforme o intervalo de foco (${m[1]}), sem limites padrão de duração.`,
        fr: `Sélectionné exactement selon la plage horaire ciblée (${m[1]}), sans contrainte de durée par défaut.`,
        ja: `指定された時間範囲 (${m[1]}) に厳密に一致させて選択しました。`,
        ko: `지정한 집중 시간 범위(${m[1]})에 맞춰 기본 길이 제한 없이 선택되었습니다.`,
        zh: `已严格按指定时间范围 (${m[1]}) 选取，不受默认时长限制。`,
      }),
  },
  {
    pattern: /^Kompilasi (\d+) potongan terbaik \(~(\d+) dtk\)(?:\s*·\s*Fokus:\s*(.+?))?\.?$/i,
    translate: (m, loc) => {
      const foc = m[3] ? m[3].trim() : '';
      return pick(loc, {
        id: `Kompilasi ${m[1]} potongan terbaik (~${m[2]} dtk)${foc ? ` · Fokus: ${foc}` : ''}.`,
        en: `Compilation of top ${m[1]} moments (~${m[2]}s)${foc ? ` · Focus: ${foc}` : ''}.`,
        es: `Recopilación de los ${m[1]} mejores cortes (~${m[2]} s)${foc ? ` · Enfoque: ${foc}` : ''}.`,
        pt: `Compilação dos ${m[1]} melhores cortes (~${m[2]} s)${foc ? ` · Foco: ${foc}` : ''}.`,
        fr: `Compilation des ${m[1]} meilleurs extraits (~${m[2]} s)${foc ? ` · Focus : ${foc}` : ''}.`,
        ja: `ベストシーン ${m[1]} 本のコンピレーション (約${m[2]}秒)${foc ? ` · フォーカス: ${foc}` : ''}。`,
        ko: `최고 하이라이트 ${m[1]}개 컴필레이션 (약 ${m[2]}초)${foc ? ` · 포커스: ${foc}` : ''}.`,
        zh: `精选 ${m[1]} 段最佳片段合集（约 ${m[2]} 秒）${foc ? ` · 焦点：${foc}` : ''}。`,
      });
    },
  },
  {
    pattern: /^Kompilasi (\d+) Momen Terbaik$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Kompilasi ${m[1]} Momen Terbaik`,
        en: `Top ${m[1]} Moments Compilation`,
        es: `Recopilación de ${m[1]} Mejores Momentos`,
        pt: `Compilação dos ${m[1]} Melhores Momentos`,
        fr: `Compilation des ${m[1]} Meilleurs Moments`,
        ja: `ベストモーメント ${m[1]} 選コンピレーション`,
        ko: `최고의 순간 ${m[1]}선 컴필레이션`,
        zh: `${m[1]} 大高光时刻合集`,
      }),
  },
  {
    pattern: /^Kompilasi:\s*(.+)$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Kompilasi: ${m[1]}`,
        en: `Compilation: ${m[1]}`,
        es: `Recopilación: ${m[1]}`,
        pt: `Compilação: ${m[1]}`,
        fr: `Compilation : ${m[1]}`,
        ja: `コンピレーション: ${m[1]}`,
        ko: `컴필레이션: ${m[1]}`,
        zh: `合集：${m[1]}`,
      }),
  },

  // Common AI, Addons, VoiceStudio, Server errors
  {
    pattern: /^Permintaan AI dibatalkan\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Permintaan AI dibatalkan.',
        en: 'AI request cancelled.',
        es: 'Solicitud de IA cancelada.',
        pt: 'Solicitação de IA cancelada.',
        fr: 'Requête IA annulée.',
        ja: 'AI リクエストがキャンセルされました。',
        ko: 'AI 요청이 취소되었습니다.',
        zh: 'AI 请求已取消。',
      }),
  },
  {
    pattern: /^Server Ollama lokal tidak merespons di (.+)$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Server Ollama lokal tidak merespons di ${m[1]}`,
        en: `Local Ollama server did not respond at ${m[1]}`,
        es: `El servidor local de Ollama no respondió en ${m[1]}`,
        pt: `O servidor local Ollama não respondeu em ${m[1]}`,
        fr: `Le serveur Ollama local n'a pas répondu à ${m[1]}`,
        ja: `ローカル Ollama サーバーが応答しません (${m[1]})`,
        ko: `로컬 Ollama 서버가 응답하지 않습니다 (${m[1]})`,
        zh: `本地 Ollama 服务无响应：${m[1]}`,
      }),
  },
  {
    pattern: /^Tidak ada model Ollama lokal yang terpasang\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Tidak ada model Ollama lokal yang terpasang.',
        en: 'No local Ollama models are installed.',
        es: 'No hay modelos locales de Ollama instalados.',
        pt: 'Nenhum modelo local do Ollama está instalado.',
        fr: "Aucun modèle Ollama local n'est installé.",
        ja: 'ローカル Ollama モデルがインストールされていません。',
        ko: '설치된 로컬 Ollama 모델이 없습니다.',
        zh: '未安装本地 Ollama 模型。',
      }),
  },
  {
    pattern: /^Pemasangan addon dibatalkan\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Pemasangan addon dibatalkan.',
        en: 'Addon installation cancelled.',
        es: 'Instalación de complemento cancelada.',
        pt: 'Instalação do complemento cancelada.',
        fr: 'Installation du module annulée.',
        ja: 'アドオンのインストールがキャンセルされました。',
        ko: '애드온 설치가 취소되었습니다.',
        zh: '插件安装已取消。',
      }),
  },
  {
    pattern: /^Paket addon desktop hanya tersedia pada runtime Desktop \/ server lokal\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Paket addon desktop hanya tersedia pada runtime Desktop / server lokal.',
        en: 'Desktop addon packs are only available in the Desktop runtime / local server.',
        es: 'Los paquetes de complementos de escritorio solo están disponibles en la app de Escritorio.',
        pt: 'Os pacotes de complementos desktop estão disponíveis apenas no aplicativo Desktop.',
        fr: "Les packs d'extensions bureau sont uniquement disponibles dans l'app Bureau.",
        ja: 'デスクトップアドオンはデスクトップ版ランタイムでのみ利用可能です。',
        ko: '데스크톱 애드온 팩은 데스크톱 런타임/로컬 서버에서만 사용할 수 있습니다.',
        zh: '桌面插件包仅在桌面运行时/本地服务中可用。',
      }),
  },
  {
    pattern: /^VoiceStudio lokal \(127\.0\.0\.1:3900\) belum (?:aktif|merespons permintaan impor)\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'VoiceStudio lokal (127.0.0.1:3900) belum aktif.',
        en: 'Local VoiceStudio (127.0.0.1:3900) is not running yet.',
        es: 'VoiceStudio local (127.0.0.1:3900) aún no está activo.',
        pt: 'O VoiceStudio local (127.0.0.1:3900) ainda não está ativo.',
        fr: "VoiceStudio local (127.0.0.1:3900) n'est pas encore actif.",
        ja: 'ローカル VoiceStudio (127.0.0.1:3900) がまだ起動していません。',
        ko: '로컬 VoiceStudio (127.0.0.1:3900)가 아직 실행 중이 아닙니다.',
        zh: '本地 VoiceStudio (127.0.0.1:3900) 尚未启动。',
      }),
  },
  {
    pattern: /^VoiceStudio gagal menghasilkan audio\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'VoiceStudio gagal menghasilkan audio.',
        en: 'VoiceStudio failed to generate audio.',
        es: 'VoiceStudio no pudo generar el audio.',
        pt: 'O VoiceStudio falhou ao gerar o áudio.',
        fr: 'VoiceStudio n’a pas pu générer l’audio.',
        ja: 'VoiceStudio での音声生成に失敗しました。',
        ko: 'VoiceStudio가 오디오를 생성하지 못했습니다.',
        zh: 'VoiceStudio 生成音频失败。',
      }),
  },
  {
    pattern: /^Audio dari VoiceStudio kosong\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Audio dari VoiceStudio kosong.',
        en: 'Audio returned by VoiceStudio is empty.',
        es: 'El audio devuelto por VoiceStudio está vacío.',
        pt: 'O áudio retornado pelo VoiceStudio está vazio.',
        fr: "L'audio renvoyé par VoiceStudio est vide.",
        ja: 'VoiceStudio から返された音声が空です。',
        ko: 'VoiceStudio에서 반환된 오디오가 비어 있습니다.',
        zh: 'VoiceStudio 返回的音频为空。',
      }),
  },
  {
    pattern: /^Endpoint API tidak ditemukan\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Endpoint API tidak ditemukan.',
        en: 'API endpoint not found.',
        es: 'Endpoint de API no encontrado.',
        pt: 'Endpoint de API não encontrado.',
        fr: 'Point de terminaison API introuvable.',
        ja: 'API エンドポイントが見つかりません。',
        ko: 'API 엔드포인트를 찾을 수 없습니다.',
        zh: '未找到 API 端点。',
      }),
  },
  {
    pattern: /^Ollama\/LLM Mandiri tidak aktif dan API Key AI belum diisi\..*$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Ollama/LLM Mandiri tidak aktif dan API Key AI belum diisi. Aktifkan AI lokal atau isi API Key di Pengaturan AI.',
        en: 'Ollama / Standalone LLM is offline and no Cloud AI API Key is set. Enable Local AI or add an API Key in AI Settings.',
        es: 'Ollama / LLM independiente está inactivo y no hay API Key configurada. Activa la IA local o añade una API Key en Ajustes de IA.',
        pt: 'Ollama / LLM independente está inativo e nenhuma API Key foi definida. Ative a IA local ou adicione uma API Key.',
        fr: 'Ollama / LLM autonome est inactif et aucune clé API n’est configurée. Activez l’IA locale ou ajoutez une clé API.',
        ja: 'Ollama / スタンドアロン LLM が無効で API キーも未設定です。ローカル AI を有効にするか AI 設定で API キーを入力してください。',
        ko: 'Ollama / 독립 실행형 LLM이 비활성이고 API 키가 없습니다. 로컬 AI를 켜거나 AI 설정에서 API 키를 입력하세요.',
        zh: 'Ollama / 独立 LLM 未启动且未填写 AI API 密钥。请启用本地 AI 或在 AI 设置中填写 API 密钥。',
      }),
  },
  {
    pattern: /^Penerjemahan offline hanya berjalan di Desktop atau memerlukan API Key AI di Web\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Penerjemahan offline hanya berjalan di Desktop atau memerlukan API Key AI di Web.',
        en: 'Offline translation only runs on Desktop or requires an AI API Key on Web.',
        es: 'La traducción sin conexión solo funciona en Escritorio o requiere una API Key en la Web.',
        pt: 'A tradução offline só funciona no Desktop ou requer uma API Key de IA na Web.',
        fr: "La traduction hors ligne fonctionne uniquement sur Bureau ou nécessite une clé API sur le Web.",
        ja: 'オフライン翻訳はデスクトップ版のみで動作するか、Web版では AI API キーが必要です。',
        ko: '오프라인 번역은 데스크톱에서만 실행되거나 웹에서는 AI API 키가 필요합니다.',
        zh: '离线翻译仅在桌面版运行，网页版需要配置 AI API 密钥。',
      }),
  },
  // Additional server/apiApp.ts, server/externalAi.ts, server/videoLinks.ts errors
  {
    pattern: /^Format repositori GitHub harus "pemilik\/nama-repo"\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Format repositori GitHub harus "pemilik/nama-repo".',
        en: 'GitHub repository format must be "owner/repo".',
        es: 'El formato del repositorio de GitHub debe ser "propietario/repo".',
        pt: 'O formato do repositório GitHub deve ser "dono/repo".',
        fr: 'Le format du dépôt GitHub doit être « propriétaire/dépôt ».',
        ja: 'GitHub リポジトリ形式は "owner/repo" にしてください。',
        ko: 'GitHub 저장소 형식은 "owner/repo"여야 합니다.',
        zh: 'GitHub 仓库格式必须为“owner/repo”。',
      }),
  },
  {
    pattern: /^Rilis resmi tidak ditemukan pada repositori "([^"]+)"\.?$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Rilis resmi tidak ditemukan pada repositori "${m[1]}".`,
        en: `No official release found in repository "${m[1]}".`,
        es: `No se encontró ningún lanzamiento oficial en "${m[1]}".`,
        pt: `Nenhum lançamento oficial encontrado no repositório "${m[1]}".`,
        fr: `Aucune version officielle trouvée dans le dépôt « ${m[1]} ».`,
        ja: `リポジトリ "${m[1]}" に公式リリースが見つかりません。`,
        ko: `"${m[1]}" 저장소에서 공식 릴리스를 찾을 수 없습니다.`,
        zh: `在仓库“${m[1]}”中未找到正式发布版本。`,
      }),
  },
  {
    pattern: /^Target unduhan desktop tidak valid\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Target unduhan desktop tidak valid.',
        en: 'Invalid desktop download target.',
        es: 'Destino de descarga de escritorio no válido.',
        pt: 'Destino de download desktop inválido.',
        fr: 'Cible de téléchargement bureau invalide.',
        ja: '無効なデスクトップダウンロード対象です。',
        ko: '유효하지 않은 데스크톱 다운로드 대상입니다.',
        zh: '无效的桌面版下载目标。',
      }),
  },
  {
    pattern: /^Rilis Windows \(\.exe\) belum tersedia saat ini\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Rilis Windows (.exe) belum tersedia saat ini.',
        en: 'Windows (.exe) release is not available yet.',
        es: 'La versión de Windows (.exe) aún no está disponible.',
        pt: 'O lançamento Windows (.exe) ainda não está disponível.',
        fr: 'La version Windows (.exe) n’est pas encore disponible.',
        ja: 'Windows (.exe) 版リリースはまだ公開されていません。',
        ko: 'Windows (.exe) 릴리스가 아직 제공되지 않습니다.',
        zh: 'Windows (.exe) 版本暂未发布。',
      }),
  },
  {
    pattern: /^Job unduhan tidak ditemukan atau sudah kedaluwarsa\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Job unduhan tidak ditemukan atau sudah kedaluwarsa.',
        en: 'Download job not found or expired.',
        es: 'Trabajo de descarga no encontrado o caducado.',
        pt: 'Tarefa de download não encontrada ou expirada.',
        fr: 'Tâche de téléchargement introuvable ou expirée.',
        ja: 'ダウンロードジョブが見つからないか期限切れです。',
        ko: '다운로드 작업을 찾을 수 없거나 만료되었습니다.',
        zh: '未找到下载任务或任务已过期。',
      }),
  },
  {
    pattern: /^File sementara sudah kedaluwarsa atau tidak ditemukan\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'File sementara sudah kedaluwarsa atau tidak ditemukan.',
        en: 'Temporary file expired or not found.',
        es: 'El archivo temporal caducó o no se encontró.',
        pt: 'Arquivo temporário expirado ou não encontrado.',
        fr: 'Fichier temporaire expiré ou introuvable.',
        ja: '一時ファイルが期限切れまたは見つかりません。',
        ko: '임시 파일이 만료되었거나 찾을 수 없습니다.',
        zh: '临时文件已过期或未找到。',
      }),
  },
  {
    pattern: /^Masukkan API Key terlebih dahulu untuk menguji koneksi AI\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Masukkan API Key terlebih dahulu untuk menguji koneksi AI.',
        en: 'Enter an API Key first to test the AI connection.',
        es: 'Ingresa una API Key primero para probar la conexión IA.',
        pt: 'Informe uma API Key primeiro para testar a conexão IA.',
        fr: "Saisissez d'abord une clé API pour tester la connexion IA.",
        ja: 'AI 接続をテストするには先に API キーを入力してください。',
        ko: 'AI 연결을 테스트하려면 먼저 API 키를 입력하세요.',
        zh: '请先输入 API 密钥再测试 AI 连接。',
      }),
  },
  {
    pattern: /^Persetujuan pengguna diperlukan sebelum mengirim audio ke layanan transkripsi\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Persetujuan pengguna diperlukan sebelum mengirim audio ke layanan transkripsi.',
        en: 'User consent is required before sending audio to the transcription service.',
        es: 'Se requiere consentimiento del usuario antes de enviar audio para transcripción.',
        pt: 'Consentimento do usuário necessário antes de enviar áudio para transcrição.',
        fr: "Le consentement de l'utilisateur est requis avant d'envoyer l'audio pour transcription.",
        ja: '文字起こしサービスへ音声を送信するにはユーザーの同意が必要です。',
        ko: '음성 받아쓰기 서비스로 오디오를 전송하려면 사용자 동의가 필요합니다.',
        zh: '将音频发送至转录服务前需要用户同意。',
      }),
  },
  {
    pattern: /^Data audio tidak ditemukan\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Data audio tidak ditemukan.',
        en: 'Audio data not found.',
        es: 'No se encontraron datos de audio.',
        pt: 'Dados de áudio não encontrados.',
        fr: 'Données audio introuvables.',
        ja: '音声データが見つかりません。',
        ko: '오디오 데이터를 찾을 수 없습니다.',
        zh: '未找到音频数据。',
      }),
  },
  {
    pattern: /^API Key belum diisi\.\s*Isi API Key.*$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'API Key belum diisi. Isi API Key (Gemini, OpenAI, atau Groq) di kotak API AI atau unggah subtitle .srt/.vtt.',
        en: 'API Key is not set. Add a Gemini, OpenAI, or Groq API Key in AI API settings or upload an .srt/.vtt subtitle.',
        es: 'Falta la API Key. Añade una clave de Gemini, OpenAI o Groq o sube un subtítulo .srt/.vtt.',
        pt: 'API Key não preenchida. Adicione uma chave Gemini, OpenAI ou Groq ou envie um arquivo .srt/.vtt.',
        fr: 'Clé API non renseignée. Ajoutez une clé Gemini, OpenAI ou Groq ou importez un fichier .srt/.vtt.',
        ja: 'API キーが未設定です。Gemini / OpenAI / Groq キーを入力するか .srt/.vtt 字幕をアップロードしてください。',
        ko: 'API 키가 설정되지 않았습니다. Gemini, OpenAI 또는 Groq 키를 입력하거나 .srt/.vtt 자막을 업로드하세요.',
        zh: '未填写 API 密钥。请在设置中填写 Gemini/OpenAI/Groq 密钥或上传 .srt/.vtt 字幕。',
      }),
  },
  {
    pattern: /^Pengaturan perangkat & vault API lokal hanya tersedia di aplikasi Desktop\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Pengaturan perangkat & vault API lokal hanya tersedia di aplikasi Desktop.',
        en: 'Device settings & local API vault are only available in the Desktop app.',
        es: 'La configuración del dispositivo y bóveda API local solo están disponibles en Escritorio.',
        pt: 'Configurações do dispositivo e cofre de API local estão disponíveis apenas no app Desktop.',
        fr: 'Les paramètres matériels et le coffre API local sont réservés à l’app Bureau.',
        ja: 'デバイス設定とローカル API 保管庫はデスクトップ版でのみ利用できます。',
        ko: '장치 설정 및 로컬 API 보관함은 데스크톱 앱에서만 사용할 수 있습니다.',
        zh: '设备硬件设置与本地 API 保险库仅在桌面应用中可用。',
      }),
  },
  {
    pattern: /^Belum ada API Key yang tersimpan di vault Desktop\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Belum ada API Key yang tersimpan di vault Desktop.',
        en: 'No API Key is stored in the Desktop vault yet.',
        es: 'Aún no hay ninguna API Key guardada en la bóveda de Escritorio.',
        pt: 'Nenhuma API Key salva no cofre do Desktop ainda.',
        fr: 'Aucune clé API enregistrée dans le coffre Bureau.',
        ja: 'デスクトップ保管庫に API キーがまだ保存されていません。',
        ko: '데스크톱 보관함에 저장된 API 키가 아직 없습니다.',
        zh: '桌面保险库中尚未保存任何 API 密钥。',
      }),
  },
  {
    pattern: /^Mirror addon desktop hanya tersedia di aplikasi Desktop\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Mirror addon desktop hanya tersedia di aplikasi Desktop.',
        en: 'Desktop addon mirrors are only available in the Desktop app.',
        es: 'Los espejos de complementos solo están disponibles en la app de Escritorio.',
        pt: 'Os espelhos de complementos estão disponíveis apenas no app Desktop.',
        fr: 'Les miroirs d’extensions sont uniquement disponibles dans l’app Bureau.',
        ja: 'デスクトップアドオンミラーはデスクトップ版でのみ利用できます。',
        ko: '데스크톱 애드온 미러는 데스크톱 앱에서만 사용할 수 있습니다.',
        zh: '桌面插件镜像仅在桌面应用中可用。',
      }),
  },
  {
    pattern: /^Audio WAV kosong\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Audio WAV kosong.',
        en: 'WAV audio is empty.',
        es: 'El audio WAV está vacío.',
        pt: 'O áudio WAV está vazio.',
        fr: "L'audio WAV est vide.",
        ja: 'WAV 音声が空です。',
        ko: 'WAV 오디오가 비어 있습니다.',
        zh: 'WAV 音频为空。',
      }),
  },
  {
    pattern: /^Paket frame kosong\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Paket frame kosong.',
        en: 'Frame batch is empty.',
        es: 'El lote de fotogramas está vacío.',
        pt: 'O pacote de quadros está vazio.',
        fr: 'Le lot d’images est vide.',
        ja: 'フレームバッチが空です。',
        ko: '프레임 배치가 비어 있습니다.',
        zh: '帧数据包为空。',
      }),
  },
  {
    pattern: /^Hasil render FFmpeg tidak ditemukan\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Hasil render FFmpeg tidak ditemukan.',
        en: 'FFmpeg render output not found.',
        es: 'No se encontró el resultado del renderizado FFmpeg.',
        pt: 'Resultado de renderização FFmpeg não encontrado.',
        fr: 'Résultat du rendu FFmpeg introuvable.',
        ja: 'FFmpeg のレンダリング出力が見つかりません。',
        ko: 'FFmpeg 렌더링 결과를 찾을 수 없습니다.',
        zh: '未找到 FFmpeg 渲染输出。',
      }),
  },
  {
    pattern: /^VoiceStudio lokal hanya tersedia di aplikasi desktop\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'VoiceStudio lokal hanya tersedia di aplikasi desktop.',
        en: 'Local VoiceStudio is only available in the Desktop app.',
        es: 'VoiceStudio local solo está disponible en la app de Escritorio.',
        pt: 'O VoiceStudio local está disponível apenas no app Desktop.',
        fr: "VoiceStudio local n'est disponible que dans l'app Bureau.",
        ja: 'ローカル VoiceStudio はデスクトップ版でのみ利用できます。',
        ko: '로컬 VoiceStudio는 데스크톱 앱에서만 사용할 수 있습니다.',
        zh: '本地 VoiceStudio 仅在桌面应用中可用。',
      }),
  },
  {
    pattern: /^Impor VoiceStudio lokal hanya tersedia di aplikasi desktop\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Impor VoiceStudio lokal hanya tersedia di aplikasi desktop.',
        en: 'Local VoiceStudio import is only available in the Desktop app.',
        es: 'La importación a VoiceStudio local solo está disponible en Escritorio.',
        pt: 'A importação no VoiceStudio local está disponível apenas no Desktop.',
        fr: "L'import VoiceStudio local est réservé à l'app Bureau.",
        ja: 'ローカル VoiceStudio インポートはデスクトップ版専用です。',
        ko: '로컬 VoiceStudio 가져오기는 데스크톱 앱에서만 지원됩니다.',
        zh: '本地 VoiceStudio 导入仅在桌面应用中可用。',
      }),
  },
  {
    pattern: /^Centang pernyataan izin pemilik suara sebelum membuat profil di VoiceStudio\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Centang pernyataan izin pemilik suara sebelum membuat profil di VoiceStudio.',
        en: 'Check the voice-owner permission box before creating a VoiceStudio profile.',
        es: 'Marca la casilla de permiso del titular de la voz antes de crear el perfil.',
        pt: 'Marque a permissão do titular da voz antes de criar o perfil no VoiceStudio.',
        fr: "Cochez l'autorisation du propriétaire de la voix avant de créer le profil.",
        ja: 'プロフィールを作成する前に音声所有者の許可チェックを入れてください。',
        ko: '프로필을 생성하기 전에 음성 소유자 동의 확인란을 선택하세요.',
        zh: '创建 VoiceStudio 档案前请先勾选声音所有者授权声明。',
      }),
  },
  {
    pattern: /^Model tidak menghasilkan daftar adegan\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Model tidak menghasilkan daftar adegan.',
        en: 'Model did not return a scene list.',
        es: 'El modelo no devolvió una lista de escenas.',
        pt: 'O modelo não retornou uma lista de cenas.',
        fr: "Le modèle n'a pas renvoyé de liste de scènes.",
        ja: 'モデルからシーン一覧が返されませんでした。',
        ko: '모델이 장면 목록을 반환하지 않았습니다.',
        zh: '模型未返回分镜场景列表。',
      }),
  },
  {
    pattern: /^Prompt gambar adegan kosong\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Prompt gambar adegan kosong.',
        en: 'Scene image prompt is empty.',
        es: 'El prompt de imagen de escena está vacío.',
        pt: 'O prompt de imagem da cena está vazio.',
        fr: "Le prompt d'image de scène est vide.",
        ja: 'シーン画像のプロンプトが空です。',
        ko: '장면 이미지 프롬프트가 비어 있습니다.',
        zh: '场景图像提示词为空。',
      }),
  },
  {
    pattern: /^Endpoint gambar lokal tidak merespons\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Endpoint gambar lokal tidak merespons.',
        en: 'Local image endpoint is not responding.',
        es: 'El endpoint de imagen local no responde.',
        pt: 'O endpoint de imagem local não está respondendo.',
        fr: "Le serveur d'image local ne répond pas.",
        ja: 'ローカル画像エンドポイントが応答しません。',
        ko: '로컬 이미지 엔드포인트가 응답하지 않습니다.',
        zh: '本地生图端点无响应。',
      }),
  },
  {
    pattern: /^Gunakan generator Studio Art lokal untuk adegan ini\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Gunakan generator Studio Art lokal untuk adegan ini.',
        en: 'Use the local Studio Art generator for this scene.',
        es: 'Usa el generador local Studio Art para esta escena.',
        pt: 'Use o gerador local Studio Art para esta cena.',
        fr: 'Utilisez le générateur local Studio Art pour cette scène.',
        ja: 'このシーンにはローカル Studio Art ジェネレーターを使用してください。',
        ko: '이 장면에는 로컬 Studio Art 생성기를 사용하세요.',
        zh: '此场景请使用本地 Studio Art 生成器。',
      }),
  },
  {
    pattern: /^Teks narasi kosong\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Teks narasi kosong.',
        en: 'Narration text is empty.',
        es: 'El texto de narración está vacío.',
        pt: 'O texto de narração está vazio.',
        fr: 'Le texte de narration est vide.',
        ja: 'ナレーションテキストが空です。',
        ko: '내레이션 텍스트가 비어 있습니다.',
        zh: '旁白文本为空。',
      }),
  },
  {
    pattern: /^Model TTS tidak mengembalikan data audio\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Model TTS tidak mengembalikan data audio.',
        en: 'TTS model returned no audio data.',
        es: 'El modelo TTS no devolvió datos de audio.',
        pt: 'O modelo TTS não retornou dados de áudio.',
        fr: "Le modèle TTS n'a renvoyé aucune donnée audio.",
        ja: 'TTS モデルから音声データが返されませんでした。',
        ko: 'TTS 모델이 오디오 데이터를 반환하지 않았습니다.',
        zh: 'TTS 模型未返回音频数据。',
      }),
  },
  {
    pattern: /^Minimal diperlukan 3 baris subtitle untuk deteksi momen viral AI\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Minimal diperlukan 3 baris subtitle untuk deteksi momen viral AI.',
        en: 'At least 3 subtitle lines are required for AI viral moment detection.',
        es: 'Se necesitan al menos 3 líneas de subtítulos para detectar momentos virales con IA.',
        pt: 'São necessárias pelo menos 3 linhas de legenda para detectar momentos virais com IA.',
        fr: 'Au moins 3 lignes de sous-titres sont requises pour détecter les moments viraux IA.',
        ja: 'AI ハイライト検出には少なくとも3行の字幕が必要です。',
        ko: 'AI 바이럴 구간 감지를 위해 최소 3줄의 자막이 필요합니다.',
        zh: 'AI 爆款高光检测至少需要 3 行字幕。',
      }),
  },
  {
    pattern: /^API Key AI belum diisi\.\s*Buka Pengaturan API AI.*$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'API Key AI belum diisi. Buka Pengaturan API AI untuk memasukkan API Key Anda.',
        en: 'AI API Key is not configured. Open AI API Settings to enter your key.',
        es: 'Falta la API Key de IA. Abre Ajustes de API IA para introducir tu clave.',
        pt: 'API Key de IA não configurada. Abra Ajustes de API IA para inserir sua chave.',
        fr: 'Clé API IA manquante. Ouvrez les paramètres API IA pour saisir votre clé.',
        ja: 'AI API キーが未設定です。AI API 設定からキーを入力してください。',
        ko: 'AI API 키가 설정되지 않았습니다. AI API 설정에서 키를 입력하세요.',
        zh: '未设置 AI API 密钥。请打开 AI API 设置填写密钥。',
      }),
  },
  {
    pattern: /^Diperlukan teks transkrip atau judul klip untuk membuat hook AI\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Diperlukan teks transkrip atau judul klip untuk membuat hook AI.',
        en: 'Transcript text or clip title is required to generate an AI hook.',
        es: 'Se necesita transcripción o título del clip para crear un gancho con IA.',
        pt: 'É necessário texto de transcrição ou título do clipe para criar um gancho IA.',
        fr: "Le texte transcrit ou le titre du clip est requis pour générer une accroche IA.",
        ja: 'AI フック生成には字幕テキストまたはクリップタイトルが必要です。',
        ko: 'AI 훅 생성을 위해 자막 텍스트 또는 클립 제목이 필요합니다.',
        zh: '生成 AI 开头钩子需要字幕文本或片段标题。',
      }),
  },
  {
    pattern: /^Tidak ada baris subtitle yang dapat diterjemahkan\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Tidak ada baris subtitle yang dapat diterjemahkan.',
        en: 'No subtitle lines available to translate.',
        es: 'No hay líneas de subtítulos para traducir.',
        pt: 'Nenhuma linha de legenda para traduzir.',
        fr: 'Aucune ligne de sous-titres à traduire.',
        ja: '翻訳できる字幕行がありません。',
        ko: '번역할 자막 줄이 없습니다.',
        zh: '没有可翻译的字幕行。',
      }),
  },
  {
    pattern: /^Masukkan perintah edit terlebih dahulu\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Masukkan perintah edit terlebih dahulu.',
        en: 'Enter an edit command first.',
        es: 'Introduce un comando de edición primero.',
        pt: 'Digite um comando de edição primeiro.',
        fr: "Saisissez d'abord une commande d'édition.",
        ja: '先に編集コマンドを入力してください。',
        ko: '먼저 편집 명령을 입력하세요.',
        zh: '请先输入剪辑指令。',
      }),
  },
  {
    pattern: /^AI tidak dapat menerjemahkan instruksi menjadi aksi editor\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'AI tidak dapat menerjemahkan instruksi menjadi aksi editor.',
        en: 'AI could not convert that instruction into an editor action.',
        es: 'La IA no pudo traducir esa instrucción en una acción del editor.',
        pt: 'A IA não conseguiu converter essa instrução em uma ação do editor.',
        fr: "L'IA n'a pas pu traduire cette instruction en action d'édition.",
        ja: 'AI は指示をエディター操作に変換できませんでした。',
        ko: 'AI가 해당 지시를 편집기 동작으로 변환하지 못했습니다.',
        zh: 'AI 无法将该指令转换为剪辑操作。',
      }),
  },
  {
    pattern: /^Perintah tidak dikenali secara instan dan API Key AI belum diisi\..*$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Perintah tidak dikenali secara instan dan API Key AI belum diisi. Gunakan format seperti "perpanjang 5 detik", "kecepatan 1.25x", atau "hapus hening".',
        en: 'Command not recognized instantly and no AI API Key is set. Try formats like "extend 5s", "speed 1.25x", or "remove dead air".',
        es: 'Comando no reconocido al instante y falta API Key. Usa formatos como "extend 5s", "speed 1.25x" o "remove dead air".',
        pt: 'Comando não reconhecido e sem API Key configurada. Use formatos como "extend 5s", "speed 1.25x" ou "remove dead air".',
        fr: 'Commande non reconnue sans clé API. Utilisez par ex. « extend 5s », « speed 1.25x » ou « remove dead air ».',
        ja: 'コマンドを即時認識できず API キーも未設定です。"extend 5s"、"speed 1.25x"、"remove dead air" 等をお試しください。',
        ko: '명령을 즉시 인식할 수 없으며 AI API 키가 없습니다. "extend 5s", "speed 1.25x", "remove dead air" 등을 사용하세요.',
        zh: '无法即时识别指令且未设置 AI API 密钥。请尝试 "extend 5s"、"speed 1.25x" 或 "remove dead air"。',
      }),
  },
  {
    pattern: /^(?:Transkripsi AI gagal|Pembuatan naskah AI gagal|Pembuatan suara narasi gagal|Deteksi momen viral AI gagal|Gagal menulis ulang judul hook AI|Penerjemahan subtitle gagal|Gagal memproses perintah edit AI):\s*(.+)$/i,
    translate: (m, loc) => {
      const inner = localizeServerMessage(m[1], loc);
      return pick(loc, {
        id: m[0],
        en: `AI request failed: ${inner}`,
        es: `Error de solicitud IA: ${inner}`,
        pt: `Falha na solicitação IA: ${inner}`,
        fr: `Échec de la requête IA : ${inner}`,
        ja: `AI リクエストに失敗しました: ${inner}`,
        ko: `AI 요청 실패: ${inner}`,
        zh: `AI 请求失败：${inner}`,
      });
    },
  },
  {
    pattern: /^Base URL endpoint Custom AI wajib diisi\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Base URL endpoint Custom AI wajib diisi.',
        en: 'Custom AI endpoint Base URL is required.',
        es: 'La URL base del endpoint IA personalizado es obligatoria.',
        pt: 'A Base URL do endpoint de IA personalizado é obrigatória.',
        fr: "L'URL de base de l'endpoint IA personnalisé est requise.",
        ja: 'カスタム AI エンドポイントの Base URL が必要です。',
        ko: '사용자 지정 AI 엔드포인트 Base URL이 필요합니다.',
        zh: '必须填写自定义 AI 端点的 Base URL。',
      }),
  },
  {
    pattern: /^Format Base URL endpoint AI tidak valid\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Format Base URL endpoint AI tidak valid.',
        en: 'Invalid AI endpoint Base URL format.',
        es: 'Formato de URL base de IA no válido.',
        pt: 'Formato inválido da Base URL de IA.',
        fr: "Format d'URL de base IA invalide.",
        ja: 'AI エンドポイントの Base URL 形式が無効です。',
        ko: 'AI 엔드포인트 Base URL 형식이 올바르지 않습니다.',
        zh: 'AI 端点 Base URL 格式无效。',
      }),
  },
  {
    pattern: /^Model AI tidak mengembalikan JSON yang valid\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Model AI tidak mengembalikan JSON yang valid.',
        en: 'AI model did not return valid JSON.',
        es: 'El modelo IA no devolvió un JSON válido.',
        pt: 'O modelo de IA não retornou JSON válido.',
        fr: "Le modèle IA n'a pas renvoyé un JSON valide.",
        ja: 'AI モデルが有効な JSON を返しませんでした。',
        ko: 'AI 모델이 올바른 JSON을 반환하지 않았습니다.',
        zh: 'AI 模型未返回有效的 JSON。',
      }),
  },
  {
    pattern: /^Respons gambar AI kosong\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Respons gambar AI kosong.',
        en: 'AI image response was empty.',
        es: 'La respuesta de imagen IA estaba vacía.',
        pt: 'A resposta de imagem da IA veio vazia.',
        fr: "La réponse d'image IA est vide.",
        ja: 'AI 画像の応答が空でした。',
        ko: 'AI 이미지 응답이 비어 있습니다.',
        zh: 'AI 图像响应为空。',
      }),
  },
  {
    pattern: /^Model tidak menghasilkan markup SVG yang valid\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Model tidak menghasilkan markup SVG yang valid.',
        en: 'Model did not generate valid SVG markup.',
        es: 'El modelo no generó marcado SVG válido.',
        pt: 'O modelo não gerou código SVG válido.',
        fr: "Le modèle n'a pas généré de balisage SVG valide.",
        ja: 'モデルが有効な SVG マークアップを生成しませんでした。',
        ko: '모델이 유효한 SVG 마크업을 생성하지 못했습니다.',
        zh: '模型未生成有效的 SVG 标记。',
      }),
  },
  {
    pattern: /^Format link video tidak valid\..*$|^Hanya link https:\/\/ atau http:\/\/ yang didukung\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Format link video tidak valid. Pastikan diawali https:// atau http://.',
        en: 'Invalid video link format. Make sure it starts with https:// or http://.',
        es: 'Formato de enlace no válido. Asegúrate de que empiece por https:// o http://.',
        pt: 'Formato de link inválido. Certifique-se de que comece com https:// ou http://.',
        fr: 'Format de lien invalide. Vérifiez qu’il commence par https:// ou http://.',
        ja: '無効な動画リンク形式です。https:// または http:// で始まる URL を入力してください。',
        ko: '잘못된 동영상 링크 형식입니다. https:// 또는 http://로 시작하는지 확인하세요.',
        zh: '视频链接格式无效，请确保以 https:// 或 http:// 开头。',
      }),
  },
  {
    pattern: /^Link tidak boleh mengandung kredensial URL\.?$|^URL endpoint tidak boleh menyertakan kredensial\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'URL tidak boleh menyertakan kredensial login.',
        en: 'URL must not contain embedded credentials.',
        es: 'La URL no debe contener credenciales incrustadas.',
        pt: 'A URL não deve conter credenciais incorporadas.',
        fr: "L'URL ne doit pas contenir d'identifiants intégrés.",
        ja: 'URL に認証情報を含めることはできません。',
        ko: 'URL에 인증 정보를 포함할 수 없습니다.',
        zh: 'URL 中不得包含登录凭据。',
      }),
  },
  {
    pattern: /^(?:Host|Alamat)\s+(?:lokal|IP privat|metadata|tujuan).*$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Host lokal atau alamat jaringan privat diblokir oleh kebijakan keamanan.',
        en: 'Local or private network addresses are blocked by security policy.',
        es: 'Las direcciones de red locales o privadas están bloqueadas por seguridad.',
        pt: 'Endereços de rede local ou privados estão bloqueados por política de segurança.',
        fr: 'Les adresses locales ou privées sont bloquées par la politique de sécurité.',
        ja: 'セキュリティポリシーによりローカルまたはプライベートネットワークアドレスはブロックされています。',
        ko: '보안 정책에 의해 로컬 또는 사설 네트워크 주소가 차단되었습니다.',
        zh: '安全策略已阻止本地或私有网络地址。',
      }),
  },
  // Hardware / GPU / Local LLM / Preflight / Whisper / VoiceStudio rules
  {
    pattern: /^Mode AI Bawaan \(CPU\) dipilih;\s*GPU\s+(.+?)\s+tidak digunakan untuk naskah ini\.?$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Mode AI Bawaan (CPU) dipilih; GPU ${m[1]} tidak digunakan untuk naskah ini.`,
        en: `Built-in AI (CPU) mode selected; GPU ${m[1]} is not used for this script.`,
        es: `Modo IA Integrada (CPU) seleccionado; la GPU ${m[1]} no se usa para este guion.`,
        pt: `Modo IA Integrada (CPU) selecionado; a GPU ${m[1]} não é usada neste roteiro.`,
        fr: `Mode IA intégrée (CPU) sélectionné ; le GPU ${m[1]} n'est pas utilisé pour ce script.`,
        ja: `内蔵 AI (CPU) モードが選択されました。この台本では GPU ${m[1]} を使用しません。`,
        ko: `내장 AI(CPU) 모드가 선택되어 이 대본에는 GPU ${m[1]}을(를) 사용하지 않습니다.`,
        zh: `已选择内置 AI (CPU) 模式；此脚本未使用 GPU ${m[1]}。`,
      }),
  },
  {
    pattern: /^GPU\s+(.+?)\s+\(([^)]+)\s*VRAM\)\s+tidak mencukupi untuk offload penuh tier ini;\s*berjalan optimal pada\s+(\d+)\s+thread CPU\.?$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `GPU ${m[1]} (${m[2].trim()} VRAM) tidak mencukupi untuk offload penuh tier ini; berjalan optimal pada ${m[3]} thread CPU.`,
        en: `GPU ${m[1]} (${m[2].trim()} VRAM) is insufficient for full tier offload; running optimally on ${m[3]} CPU threads.`,
        es: `La GPU ${m[1]} (${m[2].trim()} VRAM) no es suficiente para descarga completa; ejecutando en ${m[3]} hilos de CPU.`,
        pt: `A GPU ${m[1]} (${m[2].trim()} VRAM) é insuficiente para alocação total; rodando de forma ideal em ${m[3]} threads de CPU.`,
        fr: `Le GPU ${m[1]} (${m[2].trim()} VRAM) est insuffisant pour un déchargement complet ; exécution optimale sur ${m[3]} threads CPU.`,
        ja: `GPU ${m[1]} (${m[2].trim()} VRAM) はこのティアの全オフロードに不足しているため、${m[3]} CPU スレッドで最適化実行します。`,
        ko: `GPU ${m[1]}(${m[2].trim()} VRAM)이 이 티어 전체 오프로드에 부족하여 ${m[3]}개 CPU 스레드로 최적화 실행합니다.`,
        zh: `GPU ${m[1]} (${m[2].trim()} 显存) 不足以完全卸载此档位；已自动优化为 ${m[3]} 个 CPU 线程运行。`,
      }),
  },
  {
    pattern: /^GPU\s+(.+?)\s+belum dapat diaktifkan pada runtime LLM;\s*sistem memakai\s+(\d+)\s+thread CPU\.?$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `GPU ${m[1]} belum dapat diaktifkan pada runtime LLM; sistem memakai ${m[2]} thread CPU.`,
        en: `GPU ${m[1]} cannot be enabled in the LLM runtime yet; using ${m[2]} CPU threads.`,
        es: `La GPU ${m[1]} aún no se pudo activar en el runtime LLM; usando ${m[2]} hilos de CPU.`,
        pt: `A GPU ${m[1]} ainda não pôde ser ativada no runtime LLM; usando ${m[2]} threads de CPU.`,
        fr: `Le GPU ${m[1]} n'a pas encore pu être activé sur le runtime LLM ; utilisation de ${m[2]} threads CPU.`,
        ja: `GPU ${m[1]} を LLM ランタイムでまだ有効化できないため、${m[2]} CPU スレッドを使用します。`,
        ko: `LLM 런타임에서 GPU ${m[1]}을(를) 아직 활성화할 수 없어 ${m[2]}개 CPU 스레드를 사용합니다.`,
        zh: `LLM 运行时尚无法启用 GPU ${m[1]}；系统正在使用 ${m[2]} 个 CPU 线程。`,
      }),
  },
  {
    pattern: /^GPU\s+(.+?)\s+tidak terpakai karena runtime LLM lokal belum siap;\s*sistem mengoptimalkan\s+(\d+)\s+thread CPU\.?$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `GPU ${m[1]} tidak terpakai karena runtime LLM lokal belum siap; sistem mengoptimalkan ${m[2]} thread CPU.`,
        en: `GPU ${m[1]} is idle because the local LLM runtime is not ready; tuned ${m[2]} CPU threads.`,
        es: `La GPU ${m[1]} no se usó porque el runtime LLM local no está listo; se optimizaron ${m[2]} hilos de CPU.`,
        pt: `A GPU ${m[1]} não foi usada porque o runtime LLM local não está pronto; ${m[2]} threads de CPU otimizados.`,
        fr: `Le GPU ${m[1]} est inutilisé car le runtime LLM local n'est pas prêt ; ${m[2]} threads CPU optimisés.`,
        ja: `ローカル LLM ランタイムが未準備のため GPU ${m[1]} は使用されず、${m[2]} CPU スレッドを最適化しました。`,
        ko: `로컬 LLM 런타임이 준비되지 않아 GPU ${m[1]} 대신 ${m[2]}개 CPU 스레드를 최적화해 사용합니다.`,
        zh: `由于本地 LLM 运行时未就绪，未使用 GPU ${m[1]}；系统已优化为 ${m[2]} 个 CPU 线程。`,
      }),
  },
  {
    pattern: /^Ollama tidak dapat dipakai \((.+)\)\.?$/i,
    translate: (m, loc) => {
      const reason = localizeServerMessage(m[1], loc);
      return pick(loc, {
        id: `Ollama tidak dapat dipakai (${reason})`,
        en: `Ollama unavailable (${reason})`,
        es: `Ollama no disponible (${reason})`,
        pt: `Ollama indisponível (${reason})`,
        fr: `Ollama indisponible (${reason})`,
        ja: `Ollama は利用できません (${reason})`,
        ko: `Ollama 사용 불가 (${reason})`,
        zh: `Ollama 不可用 (${reason})`,
      });
    },
  },
  {
    pattern: /^LLM Mandiri\/OpenAI lokal tidak tersedia \((.+)\)\.?$/i,
    translate: (m, loc) => {
      const reason = localizeServerMessage(m[1], loc);
      return pick(loc, {
        id: `LLM Mandiri/OpenAI lokal tidak tersedia (${reason})`,
        en: `Standalone/OpenAI local LLM unavailable (${reason})`,
        es: `LLM local independiente/OpenAI no disponible (${reason})`,
        pt: `LLM local independente/OpenAI indisponível (${reason})`,
        fr: `LLM local autonome/OpenAI indisponible (${reason})`,
        ja: `スタンドアロン / ローカル OpenAI LLM は利用できません (${reason})`,
        ko: `독립 실행형/로컬 OpenAI LLM 사용 불가 (${reason})`,
        zh: `独立/本地 OpenAI 兼容 LLM 不可用 (${reason})`,
      });
    },
  },
  {
    pattern: /^Dialihkan otomatis ke AI Bawaan Desktop agar pembuatan naskah tetap berjalan\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Dialihkan otomatis ke AI Bawaan Desktop agar pembuatan naskah tetap berjalan.',
        en: 'Automatically switched to Desktop Built-in AI so script generation keeps running.',
        es: 'Cambiado automáticamente a la IA Integrada de Escritorio para continuar generando el guion.',
        pt: 'Alternado automaticamente para a IA Integrada do Desktop para manter a geração do roteiro.',
        fr: 'Basculé automatiquement vers l’IA intégrée Bureau pour poursuivre la génération du script.',
        ja: '台本生成を継続するため、デスクトップ内蔵 AI に自動切り替えしました。',
        ko: '대본 생성을 계속할 수 있도록 데스크톱 내장 AI로 자동 전환되었습니다.',
        zh: '已自动切换至桌面内置 AI，以确保脚本生成继续运行。',
      }),
  },
  {
    pattern: /^Whisper CLI lokal sudah terpasang, tetapi model bahasa Whisper.*$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Whisper CLI lokal sudah terpasang, tetapi model bahasa Whisper (ggml-*.bin) belum ditemukan. Unduh model lewat Paket Addon Desktop atau isi API Key AI.',
        en: 'Local Whisper CLI is installed, but the Whisper language model (ggml-*.bin) was not found. Download it via Desktop Addon Pack or enter an AI API Key.',
        es: 'Whisper CLI local está instalado, pero falta el modelo de idioma (ggml-*.bin). Descárgalo desde Complementos de Escritorio o añade una API Key.',
        pt: 'O Whisper CLI local está instalado, mas o modelo de idioma (ggml-*.bin) não foi encontrado. Baixe pelo Pacote Desktop ou insira uma API Key.',
        fr: 'Whisper CLI local est installé, mais le modèle de langue (ggml-*.bin) est introuvable. Téléchargez-le dans les extensions ou ajoutez une clé API.',
        ja: 'ローカル Whisper CLI は導入済みですが言語モデル (ggml-*.bin) が見つかりません。デスクトップアドオンから取得するか API キーを入力してください。',
        ko: '로컬 Whisper CLI가 설치되었지만 언어 모델(ggml-*.bin)을 찾을 수 없습니다. 애드온 팩에서 다운로드하거나 API 키를 입력하세요.',
        zh: '已安装本地 Whisper CLI，但未找到语音模型 (ggml-*.bin)。请通过桌面插件包下载或填写 AI API 密钥。',
      }),
  },
  {
    pattern: /^Belum ada API Key AI dan Whisper CLI lokal tidak ditemukan\..*$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Belum ada API Key AI dan Whisper CLI lokal tidak ditemukan. Isi API Key (Gemini, OpenAI, atau Groq) di menu Kunci API AI atau unggah file subtitle .srt/.vtt.',
        en: 'No AI API Key is set and local Whisper CLI was not found. Enter a Gemini, OpenAI, or Groq key in AI API Keys or upload an .srt/.vtt subtitle.',
        es: 'Falta la API Key y no se encontró Whisper CLI local. Ingresa una clave de Gemini, OpenAI o Groq o sube un subtítulo .srt/.vtt.',
        pt: 'Nenhuma API Key definida e Whisper CLI local não encontrado. Insira uma chave Gemini, OpenAI ou Groq ou envie um arquivo .srt/.vtt.',
        fr: 'Aucune clé API configurée et Whisper CLI local introuvable. Saisissez une clé Gemini, OpenAI ou Groq ou importez un fichier .srt/.vtt.',
        ja: 'AI API キーが未設定でローカル Whisper CLI も見つかりません。API キーを入力するか .srt/.vtt 字幕をアップロードしてください。',
        ko: 'AI API 키가 없고 로컬 Whisper CLI도 없습니다. API 키를 입력하거나 .srt/.vtt 자막을 업로드하세요.',
        zh: '未设置 AI API 密钥且未找到本地 Whisper CLI。请填写 API 密钥或上传 .srt/.vtt 字幕。',
      }),
  },
  {
    pattern: /^VoiceStudio lokal \(127\.0\.0\.1:3900\) belum berjalan\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'VoiceStudio lokal (127.0.0.1:3900) belum berjalan.',
        en: 'Local VoiceStudio (127.0.0.1:3900) is not running.',
        es: 'VoiceStudio local (127.0.0.1:3900) no se está ejecutando.',
        pt: 'O VoiceStudio local (127.0.0.1:3900) não está em execução.',
        fr: "VoiceStudio local (127.0.0.1:3900) n'est pas en cours d'exécution.",
        ja: 'ローカル VoiceStudio (127.0.0.1:3900) はまだ起動していません。',
        ko: '로컬 VoiceStudio (127.0.0.1:3900)가 실행되고 있지 않습니다.',
        zh: '本地 VoiceStudio (127.0.0.1:3900) 尚未运行。',
      }),
  },
  {
    pattern: /^Gagal membaca profil VoiceStudio\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Gagal membaca profil VoiceStudio.',
        en: 'Failed to read VoiceStudio profiles.',
        es: 'Error al leer los perfiles de VoiceStudio.',
        pt: 'Falha ao ler os perfis do VoiceStudio.',
        fr: 'Échec de lecture des profils VoiceStudio.',
        ja: 'VoiceStudio プロフィールの読み込みに失敗しました。',
        ko: 'VoiceStudio 프로필을 읽지 못했습니다.',
        zh: '读取 VoiceStudio 声音档案失败。',
      }),
  },
  {
    pattern: /^Gagal mengimpor sampel ke VoiceStudio\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Gagal mengimpor sampel ke VoiceStudio.',
        en: 'Failed to import sample into VoiceStudio.',
        es: 'Error al importar la muestra a VoiceStudio.',
        pt: 'Falha ao importar amostra para o VoiceStudio.',
        fr: "Échec de l'importation de l'échantillon dans VoiceStudio.",
        ja: 'VoiceStudio へのサンプル取り込みに失敗しました。',
        ko: 'VoiceStudio로 샘플을 가져오지 못했습니다.',
        zh: '向 VoiceStudio 导入样本失败。',
      }),
  },
  {
    pattern: /^API Key AI belum diisi\.\s*(?:Buka|Masukkan).*$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'API Key AI belum diisi. Buka menu Kunci API AI untuk memasukkan API Key Anda.',
        en: 'AI API Key is not set. Open AI API Keys to enter your API Key.',
        es: 'La API Key de IA no está configurada. Abre Claves API de IA para introducir tu clave.',
        pt: 'API Key de IA não configurada. Abra Chaves API de IA para inserir sua chave.',
        fr: 'Clé API IA manquante. Ouvrez Clés API IA pour saisir votre clé.',
        ja: 'AI API キーが未入力です。AI API キー画面からキーを設定してください。',
        ko: 'AI API 키가 설정되지 않았습니다. AI API 키 메뉴에서 키를 입력하세요.',
        zh: '尚未填写 AI API 密钥，请打开“AI API 密钥”菜单填写。',
      }),
  },
  {
    pattern: /^Provider\s+(.+?)\s+tidak memiliki API TTS audio bawaan\..*$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Provider ${m[1]} tidak memiliki API TTS audio bawaan. Pilih Google Gemini atau OpenAI di kotak API AI, atau rekam suara lewat mikrofon.`,
        en: `Provider ${m[1]} does not have a built-in TTS audio API. Choose Google Gemini or OpenAI in AI API settings, or record via microphone.`,
        es: `El proveedor ${m[1]} no tiene API de voz TTS integrada. Elige Google Gemini u OpenAI, o graba con el micrófono.`,
        pt: `O provedor ${m[1]} não possui API TTS de áudio integrada. Escolha Google Gemini ou OpenAI, ou grave pelo microfone.`,
        fr: `Le fournisseur ${m[1]} n'a pas d'API TTS audio intégrée. Choisissez Google Gemini ou OpenAI, ou enregistrez au micro.`,
        ja: `プロバイダー ${m[1]} には内蔵 TTS 音声 API がありません。Google Gemini または OpenAI を選択するかマイクで録音してください。`,
        ko: `${m[1]} 제공자는 내장 TTS 오디오 API를 지원하지 않습니다. Google Gemini 또는 OpenAI를 선택하거나 마이크로 녹음하세요.`,
        zh: `服务商 ${m[1]} 没有内置语音 TTS 接口。请选择 Google Gemini / OpenAI，或使用麦克风录音。`,
      }),
  },
  {
    pattern: /^Kompilasi (\d+) potongan terpilih \(~(\d+) dtk\)(?:\s*·\s*Fokus:\s*(.+?))?\.?$/i,
    translate: (m, loc) => {
      const foc = m[3] ? m[3].trim() : '';
      return pick(loc, {
        id: `Kompilasi ${m[1]} potongan terpilih (~${m[2]} dtk)${foc ? ` · Fokus: ${foc}` : ''}.`,
        en: `Compilation of ${m[1]} selected clips (~${m[2]}s)${foc ? ` · Focus: ${foc}` : ''}.`,
        es: `Recopilación de ${m[1]} cortes seleccionados (~${m[2]} s)${foc ? ` · Enfoque: ${foc}` : ''}.`,
        pt: `Compilação de ${m[1]} cortes selecionados (~${m[2]} s)${foc ? ` · Foco: ${foc}` : ''}.`,
        fr: `Compilation de ${m[1]} extraits sélectionnés (~${m[2]} s)${foc ? ` · Focus : ${foc}` : ''}.`,
        ja: `選択した ${m[1]} シーンのコンピレーション (約${m[2]}秒)${foc ? ` · フォーカス: ${foc}` : ''}。`,
        ko: `선택한 ${m[1]}개 클립 컴필레이션 (약 ${m[2]}초)${foc ? ` · 포커스: ${foc}` : ''}.`,
        zh: `已选 ${m[1]} 段片段合集（约 ${m[2]} 秒）${foc ? ` · 焦点：${foc}` : ''}。`,
      });
    },
  },
  {
    pattern: /^Terjadi kesalahan pada server API\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Terjadi kesalahan pada server API.',
        en: 'An error occurred on the API server.',
        es: 'Se produjo un error en el servidor API.',
        pt: 'Ocorreu um erro no servidor API.',
        fr: "Une erreur est survenue sur le serveur API.",
        ja: 'API サーバーでエラーが発生しました。',
        ko: 'API 서버에서 오류가 발생했습니다.',
        zh: 'API 服务器发生错误。',
      }),
  },
  {
    pattern: /^Format input naskah tidak valid\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Format input naskah tidak valid.',
        en: 'Invalid script input format.',
        es: 'Formato de entrada de guion no válido.',
        pt: 'Formato de entrada de roteiro inválido.',
        fr: "Format d'entrée de script invalide.",
        ja: '台本入力形式が無効です。',
        ko: '대본 입력 형식이 올바르지 않습니다.',
        zh: '脚本输入格式无效。',
      }),
  },
  {
    pattern: /^Durasi target video harus berupa angka valid \(5 sampai 10 menit\)\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Durasi target video harus berupa angka valid (5 sampai 10 menit).',
        en: 'Target video duration must be a valid number (5 to 10 minutes).',
        es: 'La duración objetivo debe ser un número válido (5 a 10 minutos).',
        pt: 'A duração alvo do vídeo deve ser um número válido (5 a 10 minutos).',
        fr: 'La durée cible de la vidéo doit être un nombre valide (5 à 10 minutes).',
        ja: '目標動画時間は有効な数値（5〜10分）である必要があります。',
        ko: '목표 동영상 길이는 유효한 숫자(5~10분)여야 합니다.',
        zh: '目标视频时长必须为有效数字（5 至 10 分钟）。',
      }),
  },
  {
    pattern: /^Durasi target \(([^)]+)\) di luar batas 5-10 menit\.?$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Durasi target (${m[1]}) di luar batas 5-10 menit.`,
        en: `Target duration (${m[1]}) is outside the 5-10 minute range.`,
        es: `La duración objetivo (${m[1]}) está fuera del rango de 5 a 10 minutos.`,
        pt: `A duração alvo (${m[1]}) está fora do intervalo de 5 a 10 minutos.`,
        fr: `La durée cible (${m[1]}) est hors de la plage 5-10 minutes.`,
        ja: `目標時間 (${m[1]}) が 5〜10 分の範囲外です。`,
        ko: `목표 길이(${m[1]})가 5~10분 범위를 벗어났습니다.`,
        zh: `目标时长 (${m[1]}) 超出 5-10 分钟范围。`,
      }),
  },
  {
    pattern: /^Jumlah adegan \(sceneCount\) harus berupa bilangan bulat valid\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Jumlah adegan (sceneCount) harus berupa bilangan bulat valid.',
        en: 'Scene count (sceneCount) must be a valid integer.',
        es: 'La cantidad de escenas (sceneCount) debe ser un entero válido.',
        pt: 'A quantidade de cenas (sceneCount) deve ser um número inteiro válido.',
        fr: 'Le nombre de scènes (sceneCount) doit être un entier valide.',
        ja: 'シーン数 (sceneCount) は有効な整数である必要があります。',
        ko: '장면 수(sceneCount)는 유효한 정수여야 합니다.',
        zh: '分镜数量 (sceneCount) 必须为有效整数。',
      }),
  },
  {
    pattern: /^Rasio aspek "([^"]+)" tidak valid\..*$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Rasio aspek "${m[1]}" tidak valid. Gunakan 9:16, 16:9, 1:1, atau 4:5.`,
        en: `Invalid aspect ratio "${m[1]}". Use 9:16, 16:9, 1:1, or 4:5.`,
        es: `Relación de aspecto "${m[1]}" no válida. Usa 9:16, 16:9, 1:1 o 4:5.`,
        pt: `Proporção "${m[1]}" inválida. Use 9:16, 16:9, 1:1 ou 4:5.`,
        fr: `Format "${m[1]}" invalide. Utilisez 9:16, 16:9, 1:1 ou 4:5.`,
        ja: `アスペクト比 "${m[1]}" が無効です。9:16、16:9、1:1、4:5 のいずれかを指定してください。`,
        ko: `화면 비율 "${m[1]}"이(가) 유효하지 않습니다. 9:16, 16:9, 1:1 또는 4:5를 사용하세요.`,
        zh: `画面比例“${m[1]}”无效，请使用 9:16、16:9、1:1 或 4:5。`,
      }),
  },
  {
    pattern: /^Kode bahasa "([^"]+)" tidak valid.*$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Kode bahasa "${m[1]}" tidak valid (contoh valid: id, en).`,
        en: `Invalid language code "${m[1]}" (e.g. id, en).`,
        es: `Código de idioma "${m[1]}" no válido (ej. id, en).`,
        pt: `Código de idioma "${m[1]}" inválido (ex.: id, en).`,
        fr: `Code de langue « ${m[1]} » invalide (ex. id, en).`,
        ja: `言語コード "${m[1]}" が無効です (例: id, en)。`,
        ko: `언어 코드 "${m[1]}"이(가) 유효하지 않습니다 (예: id, en).`,
        zh: `语言代码“${m[1]}”无效（有效示例：id, en）。`,
      }),
  },
  {
    pattern: /^Tema visual "([^"]+)" tidak dikenali.*$/i,
    translate: (m, loc) =>
      pick(loc, {
        id: `Tema visual "${m[1]}" tidak dikenali (pilih cinematic, editorial, tech, atau minimal).`,
        en: `Unrecognized visual theme "${m[1]}" (choose cinematic, editorial, tech, or minimal).`,
        es: `Tema visual "${m[1]}" no reconocido (elige cinematic, editorial, tech o minimal).`,
        pt: `Tema visual "${m[1]}" não reconhecido (escolha cinematic, editorial, tech ou minimal).`,
        fr: `Thème visuel « ${m[1]} » non reconnu (choisissez cinematic, editorial, tech ou minimal).`,
        ja: `ビジュアルテーマ "${m[1]}" が無効です (cinematic, editorial, tech, minimal)。`,
        ko: `시각 테마 "${m[1]}"을(를) 인식할 수 없습니다 (cinematic, editorial, tech, minimal 중 선택).`,
        zh: `无法识别视觉主题“${m[1]}”（请选择 cinematic、editorial、tech 或 minimal）。`,
      }),
  },
  {
    pattern: /^Alamat metadata internal diblokir\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Alamat metadata internal diblokir.',
        en: 'Internal metadata addresses are blocked.',
        es: 'Las direcciones de metadatos internas están bloqueadas.',
        pt: 'Endereços de metadados internos estão bloqueados.',
        fr: 'Les adresses de métadonnées internes sont bloquées.',
        ja: '内部メタデータアドレスはブロックされています。',
        ko: '내부 메타데이터 주소가 차단되었습니다.',
        zh: '已阻止内部元数据地址访问。',
      }),
  },
  {
    pattern: /^URL unduhan update tidak valid\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'URL unduhan update tidak valid.',
        en: 'Invalid update download URL.',
        es: 'URL de descarga de actualización no válida.',
        pt: 'URL de download da atualização inválida.',
        fr: 'URL de téléchargement de mise à jour invalide.',
        ja: '更新ダウンロード URL が無効です。',
        ko: '유효하지 않은 업데이트 다운로드 URL입니다.',
        zh: '更新下载链接无效。',
      }),
  },
  {
    pattern: /^Nama file update tidak valid\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Nama file update tidak valid.',
        en: 'Invalid update filename.',
        es: 'Nombre de archivo de actualización no válido.',
        pt: 'Nome do arquivo de atualização inválido.',
        fr: 'Nom de fichier de mise à jour invalide.',
        ja: '更新ファイル名が無効です。',
        ko: '유효하지 않은 업데이트 파일 이름입니다.',
        zh: '更新文件名无效。',
      }),
  },
  {
    pattern: /^File update tidak ditemukan\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'File update tidak ditemukan.',
        en: 'Update file not found.',
        es: 'No se encontró el archivo de actualización.',
        pt: 'Arquivo de atualização não encontrado.',
        fr: 'Fichier de mise à jour introuvable.',
        ja: '更新ファイルが見つかりません。',
        ko: '업데이트 파일을 찾을 수 없습니다.',
        zh: '未找到更新文件。',
      }),
  },
  {
    pattern: /^Unduhan pembaruan lain sedang berlangsung\.?$/i,
    translate: (_m, loc) =>
      pick(loc, {
        id: 'Unduhan pembaruan lain sedang berlangsung.',
        en: 'Another update download is already in progress.',
        es: 'Ya hay otra descarga de actualización en curso.',
        pt: 'Outro download de atualização já está em andamento.',
        fr: 'Un autre téléchargement de mise à jour est déjà en cours.',
        ja: '別の更新ダウンロードがすでに進行中です。',
        ko: '다른 업데이트 다운로드가 이미 진행 중입니다.',
        zh: '另一项更新下载正在进行中。',
      }),
  },
];

/**
 * Translates backend/runtime messages (including Indonesian stage labels,
 * validation notices, hardware optimization tips, and clip reason fragments)
 * into the active UI locale for all 8 supported languages.
 */
export function localizeServerMessage(
  rawMessage: string | undefined | null,
  locale: AppLocale = getActiveLocale()
): string {
  const text = String(rawMessage || '').trim();
  if (!text) return '';

  for (const rule of RULES) {
    const match = text.match(rule.pattern);
    if (match) {
      return rule.translate(match, locale);
    }
  }

  // Handle compound sentences joined by " · " or ". " (recursive so nested separators both localize)
  if (text.includes(' · ') || text.includes('. ')) {
    const sep = text.includes(' · ') ? ' · ' : '. ';
    const parts = text.split(sep).map((p) => p.trim()).filter(Boolean);
    if (parts.length > 1) {
      let changed = false;
      const mapped = parts.map((part) => {
        const direct = localizeServerMessage(part, locale);
        if (direct !== part) {
          changed = true;
          return direct;
        }
        if (sep === '. ' && !part.endsWith('.')) {
          const withDot = localizeServerMessage(`${part}.`, locale);
          if (withDot !== `${part}.`) {
            changed = true;
            return withDot;
          }
        }
        return part;
      });
      if (changed) {
        return mapped.join(sep === ' · ' ? ' · ' : ' ');
      }
    }
  }

  return text;
}

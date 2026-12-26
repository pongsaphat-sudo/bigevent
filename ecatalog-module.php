<?php
declare(strict_types=1);

const ECATALOG_PDF_MAX_BYTES = 200 * 1024 * 1024;

function migrate_ecatalogs(PDO $pdo): void
{
    if (db_is_mysql($pdo)) {
        $existsStmt = $pdo->query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ecatalogs'");
        $tableExisted = (int) $existsStmt->fetchColumn() > 0;
    } else {
        $existsStmt = $pdo->query("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'ecatalogs'");
        $tableExisted = (int) $existsStmt->fetchColumn() > 0;
    }

    if (db_is_mysql($pdo)) {
        $pdo->exec("CREATE TABLE IF NOT EXISTS ecatalogs (
            id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
            title TEXT NOT NULL,
            title_en TEXT NULL,
            slug VARCHAR(191) NOT NULL UNIQUE,
            slug_en VARCHAR(191) NULL UNIQUE,
            description MEDIUMTEXT NULL,
            description_en MEDIUMTEXT NULL,
            client_name VARCHAR(255) NULL,
            client_name_en VARCHAR(255) NULL,
            category VARCHAR(255) NULL,
            category_en VARCHAR(255) NULL,
            publication_year SMALLINT UNSIGNED NULL,
            cover_image_path TEXT NULL,
            book_url TEXT NULL,
            pdf_path TEXT NULL,
            is_published TINYINT(1) NOT NULL DEFAULT 0,
            is_featured TINYINT(1) NOT NULL DEFAULT 0,
            sort_order INT NOT NULL DEFAULT 0,
            published_at VARCHAR(40) NULL,
            seo_focus_keyphrase TEXT NULL,
            seo_focus_keyphrase_en TEXT NULL,
            seo_title TEXT NULL,
            seo_title_en TEXT NULL,
            meta_description TEXT NULL,
            meta_description_en TEXT NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_ecatalogs_published_sort (is_published, sort_order),
            INDEX idx_ecatalogs_featured_sort (is_featured, sort_order)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } else {
        $pdo->exec("CREATE TABLE IF NOT EXISTS ecatalogs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            title_en TEXT,
            slug TEXT NOT NULL UNIQUE,
            slug_en TEXT UNIQUE,
            description TEXT,
            description_en TEXT,
            client_name TEXT,
            client_name_en TEXT,
            category TEXT,
            category_en TEXT,
            publication_year INTEGER,
            cover_image_path TEXT,
            book_url TEXT,
            pdf_path TEXT,
            is_published INTEGER NOT NULL DEFAULT 0,
            is_featured INTEGER NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 0,
            published_at TEXT,
            seo_focus_keyphrase TEXT,
            seo_focus_keyphrase_en TEXT,
            seo_title TEXT,
            seo_title_en TEXT,
            meta_description TEXT,
            meta_description_en TEXT,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )");
        db_create_index($pdo, 'idx_ecatalogs_published_sort', 'ecatalogs', ['is_published', 'sort_order']);
        db_create_index($pdo, 'idx_ecatalogs_featured_sort', 'ecatalogs', ['is_featured', 'sort_order']);
    }

    if (!$tableExisted && (int) $pdo->query("SELECT COUNT(*) FROM ecatalogs")->fetchColumn() === 0) {
        $stmt = $pdo->prepare("INSERT INTO ecatalogs (
            title, title_en, slug, slug_en, description, description_en,
            client_name, client_name_en, category, category_en, publication_year,
            book_url, is_published, is_featured, sort_order, published_at,
            seo_title, seo_title_en, meta_description, meta_description_en
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, ?, ?, ?, ?, ?)");
        $stmt->execute([
            'อีแคตตาล็อก ศรีสะเกษ',
            'Sisaket E-Catalog',
            'sisaket-business-2026',
            'sisaket-business-2026',
            'เปิดโลกธุรกิจศรีสะเกษผ่านอีแคตตาล็อกออนไลน์แบบพลิกหน้า',
            'Explore Sisaket businesses through an interactive online page-flip catalog.',
            'จังหวัดศรีสะเกษ',
            'Sisaket Province',
            'ธุรกิจและผลิตภัณฑ์ท้องถิ่น',
            'Local businesses and products',
            2026,
            'https://online.fliphtml5.com/eppkb/egfq/',
            '2026-08-25',
            'อีแคตตาล็อก ศรีสะเกษ',
            'Sisaket E-Catalog',
            'เปิดชมอีแคตตาล็อกศรีสะเกษออนไลน์ในรูปแบบหนังสือพลิกหน้า',
            'Browse the Sisaket e-catalog online in an interactive page-flip format.',
        ]);
    }
}

function ecatalog_localized(array $catalog, string $field, ?string $lang = null): string
{
    $lang = $lang ?? current_lang();
    $base = trim((string) ($catalog[$field] ?? ''));
    $english = trim((string) ($catalog[$field . '_en'] ?? ''));
    return $lang === 'en' && $english !== '' ? $english : $base;
}

function ecatalog_url(array $catalog, ?string $lang = null): string
{
    $lang = $lang ?? current_lang();
    $slug = $lang === 'en'
        ? (trim((string) ($catalog['slug_en'] ?? '')) ?: (string) $catalog['slug'])
        : (string) $catalog['slug'];
    return localized_url($lang, '/ecatalog/' . rawurlencode($slug));
}

function ecatalog_is_readable(array $catalog): bool
{
    return !empty($catalog['pdf_path']) || trim((string) ($catalog['book_url'] ?? '')) !== '';
}

// The book itself, open. The reader script opens it on the spot; without the script this is its own page.
function ecatalog_read_url(array $catalog, ?string $lang = null): string
{
    return ecatalog_url($catalog, $lang) . (ecatalog_is_readable($catalog) ? '#read' : '');
}

function ecatalog_pdf_url(array $catalog, bool $download = false): string
{
    $path = '/ecatalog/' . rawurlencode((string) $catalog['slug']) . ($download ? '/download' : '/pdf');
    $stored = __DIR__ . '/storage/ecatalog-pdfs/' . basename((string) ($catalog['pdf_path'] ?? ''));
    $version = is_file($stored)
        ? substr(hash('sha256', (string) $catalog['pdf_path'] . ':' . filesize($stored) . ':' . filemtime($stored)), 0, 12)
        : 'missing';
    return url_for($path) . '?v=' . $version;
}

function find_ecatalog_by_slug(string $slug, bool $publishedOnly = true): ?array
{
    $sql = "SELECT * FROM ecatalogs WHERE (slug = ? OR slug_en = ?)";
    if ($publishedOnly) {
        $sql .= " AND is_published = 1";
    }
    $sql .= " LIMIT 1";
    $stmt = db()->prepare($sql);
    $stmt->execute([$slug, $slug]);
    return $stmt->fetch() ?: null;
}

function ecatalog_cover(array $catalog): string
{
    return trim((string) ($catalog['cover_image_path'] ?? '')) ?: '/assets/img/og-default.png';
}

/** Width divided by height, taken from the cover picture, so that each book on the shelf has its real shape. */
function ecatalog_cover_ratio(array $catalog): float
{
    $path = rawurldecode((string) parse_url(trim((string) ($catalog['cover_image_path'] ?? '')), PHP_URL_PATH));
    $size = $path !== '' && is_file(__DIR__ . '/' . ltrim($path, '/')) ? @getimagesize(__DIR__ . '/' . ltrim($path, '/')) : false;
    return $size && $size[1] > 0 ? round(max(0.55, min(1.5, $size[0] / $size[1])), 4) : 0.707;
}

/** Browsers split unknown Thai words such as “อีแคตตาล็อก” in two; a title breaks at its spaces first. */
function ecatalog_title_html(string $title): string
{
    return implode(' ', array_map(static fn (string $word): string => '<span class="title-word' . (mb_strlen($word) > 16 ? ' title-word--long' : '') . '">' . e($word) . '</span>', preg_split('/\s+/u', trim($title)) ?: []));
}

/** The picture on the front: the uploaded cover, or one drawn from the title. */
function ecatalog_cover_face(array $catalog, string $loading = 'lazy'): string
{
    $title = ecatalog_localized($catalog, 'title');
    $client = ecatalog_localized($catalog, 'client_name');
    $category = ecatalog_localized($catalog, 'category');
    $year = trim((string) ($catalog['publication_year'] ?? ''));
    $coverPath = trim((string) ($catalog['cover_image_path'] ?? ''));
    $hasCustomCover = $coverPath !== '' && basename(parse_url($coverPath, PHP_URL_PATH) ?: $coverPath) !== 'og-default.png';
    ob_start();
    ?>
    <?php if ($hasCustomCover): ?>
        <img src="<?= e($coverPath) ?>" alt="" loading="<?= e($loading) ?>" draggable="false">
    <?php else: ?>
        <span class="ecatalog-book__generated-cover">
            <span class="ecatalog-book__brand"><span>BE</span><b>BIGEVENT</b></span>
            <span class="ecatalog-book__cover-rule"></span>
            <?php if ($category !== ''): ?><span class="ecatalog-book__kicker"><?= e($category) ?></span><?php endif; ?>
            <span class="ecatalog-book__generated-title" style="--title: <?= round(min(1, 6.6 / sqrt(max(1, mb_strlen($title)))), 3) ?>"><?= ecatalog_title_html($title) ?></span>
            <?php if ($client !== ''): ?><span class="ecatalog-book__generated-client"><?= e($client) ?></span><?php endif; ?>
            <span class="ecatalog-book__generated-footer"><span>E-CATALOG</span><span><?= e($year) ?></span></span>
        </span>
    <?php endif; ?>
    <?php
    return ob_get_clean();
}

/** The book in the homepage cards. */
function ecatalog_book_mockup(array $catalog): string
{
    ob_start();
    ?>
    <span class="ecatalog-book-stage" aria-hidden="true">
        <span class="ecatalog-book">
            <span class="ecatalog-book__pages"></span>
            <span class="ecatalog-book__cover">
                <?= ecatalog_cover_face($catalog) ?>
                <span class="ecatalog-book__spine"></span>
                <span class="ecatalog-book__shine"></span>
            </span>
            <span class="ecatalog-book__edge"></span>
        </span>
    </span>
    <?php
    return ob_get_clean();
}

/** Books standing on a shelf. Pressing one opens it in the reader, on the same page. */
function ecatalog_shelf(array $catalogs, bool $labels = true): string
{
    $lang = current_lang();
    ob_start();
    ?>
    <ul class="shelf<?= $labels ? '' : ' shelf--bare' ?>">
        <?php foreach ($catalogs as $index => $catalog): $title = ecatalog_localized($catalog, 'title'); $client = ecatalog_localized($catalog, 'client_name'); ?>
            <li class="shelf__place" style="--ratio: <?= ecatalog_cover_ratio($catalog) ?>; --turn: <?= min($index, 11) ?>">
                <a href="<?= e(ecatalog_read_url($catalog)) ?>" class="shelf-item" data-book-origin="<?= (int) $catalog['id'] ?>"<?= ecatalog_is_readable($catalog) ? ' data-book-open="' . (int) $catalog['id'] . '"' : '' ?> aria-label="<?= e(($lang === 'en' ? 'Open ' : 'เปิดอ่าน ') . $title) ?>" draggable="false">
                    <span class="shelf-item__slot" data-book-slot aria-hidden="true">
                        <span class="shelf-item__shadow"></span>
                        <span class="shelf-book">
                            <span class="shelf-book__back"></span>
                            <span class="shelf-book__side"></span>
                            <span class="shelf-book__paper"></span>
                            <span class="shelf-book__cover"><?= ecatalog_cover_face($catalog, $index < 4 ? 'eager' : 'lazy') ?></span>
                        </span>
                    </span>
                    <?php if ($labels): ?><span class="shelf-item__label"><strong><?= ecatalog_title_html($title) ?></strong><?php if ($client !== ''): ?><span><?= e($client) ?></span><?php endif; ?></span><?php endif; ?>
                </a>
            </li>
        <?php endforeach; ?>
    </ul>
    <?php
    return ob_get_clean();
}

function ecatalog_share_panel(array $catalog): string
{
    $lang = current_lang();
    $title = ecatalog_localized($catalog, 'title', $lang);
    $localHost = (string) ($_SERVER['HTTP_HOST'] ?? '');
    $isLocalPreview = (bool) preg_match('/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/', $localHost);
    $shareBase = $isLocalPreview ? 'http://' . $localHost : rtrim(absolute_url('/'), '/');
    $shareUrl = $shareBase . ecatalog_url($catalog, $lang);
    $shortUrl = $shareBase . short_url('e', (int) $catalog['id'], $lang);
    $facebookUrl = 'https://www.facebook.com/sharer/sharer.php?u=' . rawurlencode($shareUrl);
    $lineUrl = 'https://social-plugins.line.me/lineit/share?url=' . rawurlencode($shareUrl);
    $heading = $lang === 'en' ? 'Share this E-Catalog' : 'แชร์ E-Catalog เล่มนี้';
    $copyLabel = $lang === 'en' ? 'Copy link' : 'คัดลอกลิงก์';
    ob_start();
    ?>
    <div class="share-panel mt-7 max-w-2xl rounded-[1.5rem] border border-white/10 bg-white/[0.06] p-4 backdrop-blur sm:p-5">
        <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
                <p class="flex items-center gap-2 text-sm font-extrabold text-white"><i data-lucide="share-2" class="h-4 w-4 text-gold"></i><?= e($heading) ?></p>
                <p class="mt-1 text-xs text-slate-400"><?= $lang === 'en' ? 'Send it to friends or copy the short link.' : 'ส่งต่อให้เพื่อน หรือคัดลอกลิงก์ย่อได้ทันที' ?></p>
            </div>
            <div class="flex flex-wrap gap-2">
                <a href="<?= e($facebookUrl) ?>" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-2 rounded-xl bg-[#1877f2] px-4 py-2.5 text-xs font-extrabold text-white transition hover:-translate-y-0.5 hover:opacity-90" aria-label="<?= $lang === 'en' ? 'Share on Facebook' : 'แชร์ผ่าน Facebook' ?>"><span class="text-sm leading-none">f</span>Facebook</a>
                <a href="<?= e($lineUrl) ?>" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-2 rounded-xl bg-[#06c755] px-4 py-2.5 text-xs font-extrabold text-white transition hover:-translate-y-0.5 hover:opacity-90" aria-label="<?= $lang === 'en' ? 'Share on LINE' : 'แชร์ผ่าน LINE' ?>"><i data-lucide="message-circle" class="h-4 w-4"></i>LINE</a>
                <button type="button" class="copy-link-button inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-xs font-extrabold text-white transition hover:-translate-y-0.5 hover:bg-white/20" data-copy-link="<?= e($shortUrl) ?>" aria-label="<?= e($copyLabel) ?>" title="<?= e($copyLabel) ?>"><i data-lucide="copy" class="h-4 w-4"></i><?= e($copyLabel) ?></button>
            </div>
        </div>
        <div class="mt-4 flex min-w-0 items-center gap-2 border-t border-white/10 pt-3 text-xs text-slate-400"><span class="shrink-0 font-bold text-slate-300"><?= $lang === 'en' ? 'Short link:' : 'ลิงก์ย่อ:' ?></span><span class="min-w-0 truncate font-mono"><?= e($shortUrl) ?></span></div>
        <?php if ($isLocalPreview): ?><p class="mt-1 text-xs text-amber-200/80"><?= $lang === 'en' ? 'Local preview link: accessible on this computer only.' : 'ลิงก์ตัวอย่าง local เปิดได้เฉพาะเครื่องนี้' ?></p><?php endif; ?>
        <p class="copy-link-status mt-2 hidden text-xs font-bold text-emerald-400"><?= $lang === 'en' ? 'Link copied' : 'คัดลอกลิงก์แล้ว' ?></p>
    </div>
    <?php
    return ob_get_clean();
}

function ecatalog_index_page(): void
{
    $lang = current_lang();
    $q = trim((string) ($_GET['q'] ?? ''));
    $category = trim((string) ($_GET['category'] ?? ''));
    $year = (int) ($_GET['year'] ?? 0);
    $page = current_page();
    $perPage = 12;
    $where = ['is_published = 1'];
    $params = [];
    if ($q !== '') {
        $where[] = '(title LIKE ? OR title_en LIKE ? OR description LIKE ? OR description_en LIKE ? OR client_name LIKE ? OR client_name_en LIKE ?)';
        $needle = '%' . $q . '%';
        array_push($params, $needle, $needle, $needle, $needle, $needle, $needle);
    }
    if ($category !== '') {
        $where[] = '(category = ? OR category_en = ?)';
        array_push($params, $category, $category);
    }
    if ($year > 0) {
        $where[] = 'publication_year = ?';
        $params[] = $year;
    }
    $whereSql = implode(' AND ', $where);
    $count = db()->prepare("SELECT COUNT(*) FROM ecatalogs WHERE {$whereSql}");
    $count->execute($params);
    $total = (int) $count->fetchColumn();
    $offset = ($page - 1) * $perPage;
    $stmt = db()->prepare("SELECT * FROM ecatalogs WHERE {$whereSql} ORDER BY sort_order ASC, published_at DESC, id DESC LIMIT {$perPage} OFFSET {$offset}");
    $stmt->execute($params);
    $catalogs = $stmt->fetchAll();
    $categories = db()->query("SELECT DISTINCT category, category_en FROM ecatalogs WHERE is_published = 1 AND COALESCE(category, '') != '' ORDER BY category")->fetchAll();
    $years = db()->query("SELECT DISTINCT publication_year FROM ecatalogs WHERE is_published = 1 AND publication_year IS NOT NULL ORDER BY publication_year DESC")->fetchAll(PDO::FETCH_COLUMN);
    $title = $lang === 'en' ? 'E-Catalog Library' : 'คลัง E-Catalog';
    $description = $lang === 'en' ? 'Browse digital catalogs, publications and project documents from Bigevent.' : 'รวมแคตตาล็อกดิจิทัล สิ่งพิมพ์ และเอกสารโครงการจากบิ๊กอีเว้นท์';
    set_alternate_paths('/ecatalog', '/en/ecatalog');
    set_schema_extra([[
        '@type' => 'CollectionPage',
        'name' => $title,
        'description' => $description,
        'url' => absolute_url(localized_url($lang, '/ecatalog')),
    ]]);
    $filtered = $q !== '' || $category !== '' || $year > 0;
    // A handful of books needs no search box: they are all in view.
    $searchable = $filtered || (int) db()->query('SELECT COUNT(*) FROM ecatalogs WHERE is_published = 1')->fetchColumn() > 8;
    layout($title, function () use ($lang, $q, $category, $year, $catalogs, $categories, $years, $total, $page, $perPage, $filtered, $searchable): void {
        $en = $lang === 'en';
        ?>
        <section class="book-wall">
            <div class="book-wall__inner">
                <header class="book-wall__head">
                    <h1 class="book-wall__title"><?= $en ? 'E-Catalog Library' : 'คลัง E-Catalog' ?></h1>
                    <p class="book-wall__summary"><?= $en ? 'Pick a book and it opens right here.' : 'กดเล่มที่อยากอ่าน หนังสือจะเปิดขึ้นมาตรงนี้เลย' ?></p>
                    <?php if ($searchable): ?>
                        <form method="get" action="<?= e(url_for('/ecatalog')) ?>" class="shelf-search" role="search">
                            <input type="search" name="q" value="<?= e($q) ?>" placeholder="<?= $en ? 'Search catalogs or clients' : 'ค้นหาชื่อแคตตาล็อกหรือลูกค้า' ?>" aria-label="<?= $en ? 'Search catalogs or clients' : 'ค้นหาชื่อแคตตาล็อกหรือลูกค้า' ?>">
                            <select name="category" aria-label="<?= $en ? 'Category' : 'หมวดหมู่' ?>"><option value=""><?= $en ? 'All categories' : 'ทุกหมวดหมู่' ?></option><?php foreach ($categories as $item): $label = ecatalog_localized($item, 'category', $lang); ?><option value="<?= e($label) ?>" <?= $category === $label ? 'selected' : '' ?>><?= e($label) ?></option><?php endforeach; ?></select>
                            <select name="year" aria-label="<?= $en ? 'Year' : 'ปี' ?>"><option value="0"><?= $en ? 'All years' : 'ทุกปี' ?></option><?php foreach ($years as $itemYear): ?><option value="<?= (int) $itemYear ?>" <?= $year === (int) $itemYear ? 'selected' : '' ?>><?= (int) $itemYear ?></option><?php endforeach; ?></select>
                            <button class="stage-button stage-button--primary"><?= $en ? 'Search' : 'ค้นหา' ?></button>
                        </form>
                    <?php endif; ?>
                    <?php if ($filtered): ?><p class="shelf-found"><?= $en ? $total . ($total === 1 ? ' catalog' : ' catalogs') : 'พบ ' . $total . ' เล่ม' ?> <a href="<?= e(url_for('/ecatalog')) ?>"><?= $en ? 'Show all books' : 'ดูทุกเล่ม' ?></a></p><?php endif; ?>
                </header>
                <?php if ($catalogs): ?>
                    <?= ecatalog_shelf($catalogs) ?>
                    <?= pagination_html($total, $page, $perPage) ?>
                <?php elseif (!$filtered): ?>
                    <p class="shelf-empty"><?= $en ? 'There are no books on the shelf yet.' : 'ยังไม่มีหนังสือบนชั้น' ?></p>
                <?php else: ?>
                    <p class="shelf-empty"><?= $en ? 'No book matches. Try another word or show all books.' : 'ไม่มีเล่มที่ตรงกับคำค้น ลองใช้คำอื่น หรือกดดูทุกเล่ม' ?></p>
                <?php endif; ?>
            </div>
        </section>
        <?= ecatalog_reader($catalogs, $lang) ?>
        <?php
    }, $description);
}

function ecatalog_detail_page(string $slug): void
{
    $catalog = find_ecatalog_by_slug($slug);
    if (!$catalog) {
        not_found();
    }
    $lang = current_lang();
    $title = ecatalog_localized($catalog, 'seo_title', $lang) ?: ecatalog_localized($catalog, 'title', $lang);
    $description = ecatalog_localized($catalog, 'meta_description', $lang) ?: ecatalog_localized($catalog, 'description', $lang);
    $bookUrl = trim((string) ($catalog['book_url'] ?? ''));
    $hasNativePdf = !empty($catalog['pdf_path']);
    $thaiPath = '/ecatalog/' . rawurlencode((string) $catalog['slug']);
    $englishPath = '/en/ecatalog/' . rawurlencode(trim((string) ($catalog['slug_en'] ?? '')) ?: (string) $catalog['slug']);
    set_alternate_paths($thaiPath, $englishPath);
    set_schema_extra([[
        '@type' => ['CreativeWork', 'DigitalDocument'],
        'name' => ecatalog_localized($catalog, 'title', $lang),
        'description' => $description,
        'image' => absolute_url(ecatalog_cover($catalog)),
        'datePublished' => $catalog['published_at'] ?: (string) $catalog['publication_year'],
        'inLanguage' => $lang === 'en' ? 'en' : 'th',
        'url' => absolute_url(ecatalog_url($catalog, $lang)),
    ]]);
    $relatedStmt = db()->prepare("SELECT * FROM ecatalogs WHERE is_published = 1 AND id != ? AND (category = ? OR category_en = ?) ORDER BY sort_order ASC, id DESC LIMIT 3");
    $relatedStmt->execute([(int) $catalog['id'], $catalog['category'] ?? '', $catalog['category_en'] ?? '']);
    $related = $relatedStmt->fetchAll();
    layout($title, function () use ($catalog, $lang, $bookUrl, $hasNativePdf, $related): void {
        $en = $lang === 'en';
        $displayTitle = ecatalog_localized($catalog, 'title', $lang);
        $displayDescription = ecatalog_localized($catalog, 'description', $lang);
        $facts = array_filter([
            $lang === 'en' ? 'Client' : 'ลูกค้า' => ecatalog_localized($catalog, 'client_name', $lang),
            $lang === 'en' ? 'Category' : 'หมวดหมู่' => ecatalog_localized($catalog, 'category', $lang),
            $lang === 'en' ? 'Year' : 'ปี' => (string) ($catalog['publication_year'] ?? ''),
        ]);
        ?>
        <section class="book-wall book-wall--one">
            <div class="book-wall__inner">
                <div class="book-wall__copy">
                    <h1 class="page-hero__title"><?= e($displayTitle) ?></h1>
                    <?php if ($displayDescription !== ''): ?><p class="page-hero__summary whitespace-pre-line"><?= e($displayDescription) ?></p><?php endif; ?>
                    <?php if ($facts): ?><dl class="book-facts"><?php foreach ($facts as $label => $value): ?><div><dt><?= e($label) ?></dt><dd><?= e($value) ?></dd></div><?php endforeach; ?></dl><?php endif; ?>
                    <?php if (!$hasNativePdf && $bookUrl === ''): ?><p class="page-hero__summary"><?= $en ? 'This book has no file to read yet.' : 'เล่มนี้ยังไม่มีไฟล์ให้เปิดอ่าน' ?></p><?php endif; ?>
                    <div class="stage-hero__buttons">
                        <?php if ($hasNativePdf || $bookUrl !== ''): ?>
                            <a href="<?= e($hasNativePdf ? ecatalog_pdf_url($catalog) : $bookUrl) ?>" class="stage-button stage-button--primary" data-book-open="<?= (int) $catalog['id'] ?>"><i data-lucide="book-open" class="h-5 w-5"></i><?= $en ? 'Open the book' : 'เปิดอ่าน' ?></a>
                        <?php endif; ?>
                        <?php if ($hasNativePdf): ?><a href="<?= e(ecatalog_pdf_url($catalog, true)) ?>" class="stage-button stage-button--secondary"><i data-lucide="download" class="h-5 w-5"></i><?= $en ? 'Download PDF' : 'ดาวน์โหลด PDF' ?></a><?php endif; ?>
                        <?php if (is_admin()): ?><a href="/admin/ecatalog/edit?id=<?= (int) $catalog['id'] ?>" class="stage-button stage-button--secondary"><i data-lucide="pencil" class="h-5 w-5"></i><?= $en ? 'Edit' : 'แก้ไข' ?></a><?php endif; ?>
                    </div>
                    <?= ecatalog_share_panel($catalog) ?>
                    <a class="book-wall__back" href="<?= e(url_for('/ecatalog')) ?>"><?= $en ? 'See every book on the shelf' : 'ดูหนังสือทุกเล่มบนชั้น' ?></a>
                </div>
                <?= ecatalog_shelf([$catalog], false) ?>
            </div>
        </section>
        <?php if ($related): ?>
            <section class="book-wall">
                <div class="book-wall__inner">
                    <header class="book-wall__head"><h2 class="book-wall__title"><?= $en ? 'Related books' : 'เล่มที่เกี่ยวข้อง' ?></h2></header>
                    <?= ecatalog_shelf($related) ?>
                </div>
            </section>
        <?php endif; ?>
        <?= ecatalog_reader([$catalog, ...$related], $lang) ?>
        <?php
    }, $description, ecatalog_cover($catalog));
}

/** The reader for every book on this page. One window, one canvas; the script fills in the book that was pressed. */
function ecatalog_reader(array $catalogs, string $lang): string
{
    $books = [];
    foreach (array_filter($catalogs, 'ecatalog_is_readable') as $catalog) {
        $book = ['title' => ecatalog_localized($catalog, 'title', $lang), 'url' => ecatalog_url($catalog, $lang)];
        if (!empty($catalog['pdf_path'])) {
            $stored = __DIR__ . '/storage/ecatalog-pdfs/' . basename((string) $catalog['pdf_path']);
            $book += ['pdf' => ecatalog_pdf_url($catalog), 'bytes' => is_file($stored) ? filesize($stored) : 0, 'download' => ecatalog_pdf_url($catalog, true)];
        } else {
            $book += ['embed' => trim((string) $catalog['book_url'])];
        }
        $books[(int) $catalog['id']] = $book;
    }
    if (!$books) {
        return '';
    }
    $en = $lang === 'en';
    $engine = stage_asset('js/book-engine.mjs');
    $icon = static fn (string $name): string => '<i data-lucide="' . $name . '" class="h-5 w-5" aria-hidden="true"></i>';
    ob_start();
    ?>
    <dialog class="book-reader" data-book-reader data-engine="<?= e($engine) ?>" data-lang="<?= e($lang) ?>">
        <script type="application/json" data-book-list><?= json_encode($books, JSON_HEX_TAG | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) ?></script>
        <div class="book-reader__shell" data-book-shell>
            <div class="book-reader__backdrop" aria-hidden="true"></div>
            <canvas class="book-reader__canvas" data-book-canvas tabindex="-1" autofocus role="img"></canvas>
            <div class="book-reader__frame" data-book-frame></div>
            <header class="book-reader__bar book-reader__bar--top">
                <p class="book-reader__title" data-book-title></p>
                <div class="book-reader__tools">
                    <button type="button" data-book-pages-toggle aria-expanded="false"><?= $icon('layout-grid') ?><span><?= $en ? 'All pages' : 'ทุกหน้า' ?></span></button>
                    <a href="#" data-book-download hidden><?= $icon('download') ?><span><?= $en ? 'Download' : 'ดาวน์โหลด' ?></span></a>
                    <a href="#" data-book-outside target="_blank" rel="noopener noreferrer" hidden><?= $icon('external-link') ?><span><?= $en ? 'New tab' : 'แท็บใหม่' ?></span></a>
                    <button type="button" data-book-share><?= $icon('share-2') ?><span data-book-share-label data-done="<?= $en ? 'Link copied' : 'คัดลอกลิงก์แล้ว' ?>"><?= $en ? 'Share' : 'แชร์' ?></span></button>
                    <button type="button" class="book-reader__fullscreen" data-book-fullscreen><?= $icon('maximize') ?><span><?= $en ? 'Full screen' : 'เต็มจอ' ?></span></button>
                    <button type="button" class="book-reader__close" data-book-close><?= $icon('x') ?><span><?= $en ? 'Close' : 'ปิด' ?></span></button>
                </div>
            </header>
            <div class="book-reader__pages" data-book-pages hidden></div>
            <footer class="book-reader__bar book-reader__bar--bottom">
                <button type="button" class="book-reader__turn" data-book-prev aria-label="<?= $en ? 'Previous page' : 'หน้าก่อนหน้า' ?>" disabled><?= $icon('chevron-left') ?></button>
                <div class="book-reader__place">
                    <span class="book-reader__counter" data-book-counter><?= $en ? 'Opening the book' : 'กำลังเปิดหนังสือ' ?></span>
                    <span class="book-reader__progress" data-book-progress aria-hidden="true"></span>
                    <input type="range" class="book-reader__slider" data-book-slider min="1" max="1" value="1" aria-label="<?= $en ? 'Go to page' : 'เลื่อนไปหน้า' ?>">
                </div>
                <button type="button" class="book-reader__turn" data-book-next aria-label="<?= $en ? 'Next page' : 'หน้าถัดไป' ?>" disabled><?= $icon('chevron-right') ?></button>
                <div class="book-reader__zoom">
                    <button type="button" data-book-zoom-out aria-label="<?= $en ? 'Zoom out' : 'ย่อ' ?>" disabled><?= $icon('zoom-out') ?></button>
                    <button type="button" data-book-zoom-in aria-label="<?= $en ? 'Zoom in' : 'ขยาย' ?>"><?= $icon('zoom-in') ?></button>
                </div>
            </footer>
            <div class="book-reader__failure" data-book-failure role="alert" hidden>
                <p><?= $en ? 'The book did not load. Check your connection, then try again.' : 'โหลดหนังสือไม่สำเร็จ ลองเช็กอินเทอร์เน็ตแล้วกดโหลดใหม่' ?></p>
                <button type="button" class="stage-button stage-button--primary"><?= $en ? 'Load again' : 'โหลดใหม่' ?></button>
            </div>
            <p class="sr-only" data-book-status role="status"></p>
        </div>
    </dialog>
    <link rel="modulepreload" href="<?= e($engine) ?>">
    <script type="module" src="<?= e(stage_asset('js/ecatalog-reader.mjs')) ?>"></script>
    <?php
    return ob_get_clean();
}

function serve_ecatalog_pdf(string $slug, bool $download = false): void
{
    $catalog = find_ecatalog_by_slug($slug, !is_admin());
    if (!$catalog || empty($catalog['pdf_path'])) {
        not_found();
    }
    $base = realpath(__DIR__ . '/storage/ecatalog-pdfs');
    $file = realpath(__DIR__ . '/storage/' . ltrim((string) $catalog['pdf_path'], '/'));
    if (!$base || !$file || !str_starts_with($file, $base . DIRECTORY_SEPARATOR) || !is_file($file)) {
        not_found();
    }
    // A long download must not hold this visitor's session: other pages and later parts of the file would wait for it.
    session_write_close();
    $filename = slugify(ecatalog_localized($catalog, 'title')) . '.pdf';
    $asciiFilename = 'ecatalog-' . (int) $catalog['id'] . '.pdf';
    $size = filesize($file);
    $modified = filemtime($file);
    $etag = '"' . hash('sha256', $size . ':' . $modified . ':' . $file) . '"';
    $public = (int) $catalog['is_published'] === 1;
    header_remove('Expires');
    header_remove('Pragma');
    if ($public) {
        header_remove('Set-Cookie');
    }
    header('Cache-Control: ' . ($public ? 'public, no-cache, must-revalidate' : 'private, no-store'));
    header('ETag: ' . $etag);
    header('Last-Modified: ' . gmdate('D, d M Y H:i:s', $modified) . ' GMT');
    if (!$download && !isset($_SERVER['HTTP_RANGE']) && (
        trim((string) ($_SERVER['HTTP_IF_NONE_MATCH'] ?? '')) === $etag
        || (!isset($_SERVER['HTTP_IF_NONE_MATCH']) && isset($_SERVER['HTTP_IF_MODIFIED_SINCE'])
            && strtotime((string) $_SERVER['HTTP_IF_MODIFIED_SINCE']) >= $modified)
    )) {
        http_response_code(304);
        exit;
    }
    $start = 0;
    $end = $size - 1;
    if (!$download && isset($_SERVER['HTTP_RANGE'])
        && (!isset($_SERVER['HTTP_IF_RANGE']) || in_array((string) $_SERVER['HTTP_IF_RANGE'], [$etag, gmdate('D, d M Y H:i:s', $modified) . ' GMT'], true))) {
        $range = (string) $_SERVER['HTTP_RANGE'];
        if (!preg_match('/^bytes=(\d*)-(\d*)$/', $range, $matches) || ($matches[1] === '' && $matches[2] === '')) {
            header('Content-Range: bytes */' . $size);
            http_response_code(416);
            exit;
        }
        if ($matches[1] === '') {
            $start = max(0, $size - (int) $matches[2]);
        } else {
            $start = (int) $matches[1];
            if ($matches[2] !== '') {
                $end = min($end, (int) $matches[2]);
            }
        }
        if ($start >= $size || $end < $start) {
            header('Content-Range: bytes */' . $size);
            http_response_code(416);
            exit;
        }
        http_response_code(206);
        header("Content-Range: bytes {$start}-{$end}/{$size}");
    }
    header('Content-Type: application/pdf');
    header('Content-Length: ' . ($end - $start + 1));
    header('Accept-Ranges: bytes');
    $disposition = $download ? 'attachment' : 'inline';
    header("Content-Disposition: {$disposition}; filename=\"{$asciiFilename}\"; filename*=UTF-8''" . rawurlencode($filename));
    header('X-Content-Type-Options: nosniff');
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'HEAD') {
        exit;
    }
    $handle = fopen($file, 'rb');
    if (!$handle) {
        http_response_code(500);
        exit;
    }
    fseek($handle, $start);
    $remaining = $end - $start + 1;
    while ($remaining > 0 && !feof($handle)) {
        $chunk = fread($handle, min(65536, $remaining));
        if ($chunk === false || $chunk === '') {
            break;
        }
        echo $chunk;
        $remaining -= strlen($chunk);
    }
    fclose($handle);
    exit;
}

function download_ecatalog_pdf(string $slug): void
{
    serve_ecatalog_pdf($slug, true);
}

function render_home_ecatalog_section(): void
{
    $catalogs = db()->query("SELECT * FROM ecatalogs WHERE is_published = 1 AND is_featured = 1 ORDER BY sort_order ASC, published_at DESC, id DESC LIMIT 6")->fetchAll();
    if (!$catalogs) {
        return;
    }
    $lang = current_lang();
    ?>
    <section class="ecatalog-home-section bg-slate-950 px-4 py-16 text-white sm:px-6 lg:px-8" aria-labelledby="home-ecatalog-heading">
        <div class="mx-auto max-w-7xl">
            <div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                <div>
                    <p class="text-sm font-black uppercase tracking-[.25em] text-gold">Digital publications</p>
                    <h2 id="home-ecatalog-heading" class="mt-3 text-3xl font-black sm:text-4xl"><?= $lang === 'en' ? 'Explore our E-Catalogs' : 'ชั้นหนังสือ E-Catalog' ?></h2>
                    <p class="mt-3 max-w-2xl text-sm leading-7 text-slate-300"><?= $lang === 'en' ? 'Choose a cover and flip through each book on our website.' : 'เลือกปกที่สนใจ แล้วเปิดอ่านแบบพลิกหน้าได้บนเว็บไซต์ของเรา' ?></p>
                </div>
                <a href="<?= e(url_for('/ecatalog')) ?>" class="inline-flex shrink-0 items-center gap-2 text-sm font-extrabold text-white hover:text-gold"><?= $lang === 'en' ? 'View all catalogs' : 'ดู E-Catalog ทั้งหมด' ?><i data-lucide="arrow-right" class="h-4 w-4"></i></a>
            </div>
            <div class="ecatalog-home-shelf mt-10">
                <?php foreach ($catalogs as $catalog): ?>
                    <?php $title = ecatalog_localized($catalog, 'title'); $client = ecatalog_localized($catalog, 'client_name'); ?>
                    <a href="<?= e(ecatalog_read_url($catalog)) ?>" class="ecatalog-home-item group" data-book-origin="<?= (int) $catalog['id'] ?>"<?= ecatalog_is_readable($catalog) ? ' data-book-open="' . (int) $catalog['id'] . '"' : '' ?> aria-label="<?= e(($lang === 'en' ? 'Open ' : 'เปิด ') . $title) ?>">
                        <span class="ecatalog-home-item__display">
                            <?= ecatalog_book_mockup($catalog) ?>
                        </span>
                        <span class="ecatalog-home-item__meta">
                            <span class="ecatalog-home-item__eyebrow">E-Catalog<?= !empty($catalog['publication_year']) ? ' · ' . (int) $catalog['publication_year'] : '' ?></span>
                            <span class="ecatalog-home-item__title"><?= e($title) ?></span>
                            <?php if ($client !== ''): ?><span class="ecatalog-home-item__client"><?= e($client) ?></span><?php endif; ?>
                            <span class="ecatalog-home-item__action"><?= $lang === 'en' ? 'Open book' : 'เปิดอ่านหนังสือ' ?><i data-lucide="arrow-up-right" class="h-4 w-4"></i></span>
                        </span>
                    </a>
                <?php endforeach; ?>
            </div>
        </div>
    </section>
    <?= ecatalog_reader($catalogs, $lang) ?>
    <?php
}

function admin_ecatalogs(): void
{
    require_admin();
    $q = trim((string) ($_GET['q'] ?? ''));
    $status = trim((string) ($_GET['status'] ?? ''));
    $page = current_page();
    $perPage = per_page();
    $where = ['1=1'];
    $params = [];
    if ($q !== '') {
        $where[] = '(title LIKE ? OR title_en LIKE ? OR client_name LIKE ? OR client_name_en LIKE ? OR category LIKE ? OR category_en LIKE ?)';
        $needle = '%' . $q . '%';
        array_push($params, $needle, $needle, $needle, $needle, $needle, $needle);
    }
    if ($status === 'published' || $status === 'draft') {
        $where[] = 'is_published = ?';
        $params[] = $status === 'published' ? 1 : 0;
    } elseif ($status === 'featured') {
        $where[] = 'is_featured = 1';
    }
    $whereSql = implode(' AND ', $where);
    $count = db()->prepare("SELECT COUNT(*) FROM ecatalogs WHERE {$whereSql}");
    $count->execute($params);
    $total = (int) $count->fetchColumn();
    $offset = ($page - 1) * $perPage;
    $stmt = db()->prepare("SELECT * FROM ecatalogs WHERE {$whereSql} ORDER BY sort_order ASC, id DESC LIMIT {$perPage} OFFSET {$offset}");
    $stmt->execute($params);
    $rows = $stmt->fetchAll();
    admin_layout('E-Catalog', function () use ($q, $status, $rows, $total, $page, $perPage): void {
        ?>
        <div class="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-center"><div><h1 class="text-2xl font-black">E-Catalog</h1><p class="mt-1 text-sm font-semibold text-slate-500">จัดการแคตตาล็อกดิจิทัล หนังสือออนไลน์ และไฟล์ PDF</p></div><a href="/admin/ecatalog/new" class="inline-flex items-center justify-center gap-2 rounded-2xl bg-slate-950 px-5 py-3 text-sm font-extrabold text-white hover:bg-coral"><i data-lucide="plus" class="h-4 w-4"></i>เพิ่ม E-Catalog</a></div>
        <form method="get" action="/admin/ecatalog" class="mb-5 grid gap-3 rounded-[1.5rem] bg-white p-4 shadow-sm md:grid-cols-[1fr_220px_auto]"><input class="admin-field" type="search" name="q" value="<?= e($q) ?>" placeholder="ค้นหาชื่อ ลูกค้า หรือหมวดหมู่"><select class="admin-field" name="status"><option value="">ทุกสถานะ</option><option value="published" <?= $status === 'published' ? 'selected' : '' ?>>เผยแพร่</option><option value="draft" <?= $status === 'draft' ? 'selected' : '' ?>>ฉบับร่าง</option><option value="featured" <?= $status === 'featured' ? 'selected' : '' ?>>แนะนำหน้าแรก</option></select><button class="rounded-2xl bg-slate-950 px-5 py-3 text-sm font-extrabold text-white">ค้นหา</button></form>
        <div class="overflow-hidden rounded-[1.5rem] bg-white shadow-sm"><div class="overflow-x-auto"><table class="w-full min-w-[900px] text-left text-sm"><thead class="bg-slate-50 text-xs uppercase tracking-wider text-slate-500"><tr><th class="px-5 py-4">รายการ</th><th class="px-5 py-4">ปี / ลำดับ</th><th class="px-5 py-4">สถานะ</th><th class="px-5 py-4 text-right">จัดการ</th></tr></thead><tbody class="divide-y divide-slate-100"><?php foreach ($rows as $row): ?><tr><td class="px-5 py-4"><div class="flex items-center gap-4"><img src="<?= e(ecatalog_cover($row)) ?>" class="h-16 w-24 rounded-xl object-cover" alt=""><div><div class="font-extrabold"><?= e($row['title']) ?></div><div class="mt-1 text-xs text-slate-500"><?= e($row['client_name'] ?: $row['category'] ?: $row['slug']) ?></div></div></div></td><td class="px-5 py-4 text-slate-600"><?= e((string) ($row['publication_year'] ?: '-')) ?> / <?= (int) $row['sort_order'] ?></td><td class="px-5 py-4"><div class="flex flex-wrap gap-2"><span class="rounded-full px-3 py-1 text-xs font-bold <?= (int) $row['is_published'] === 1 ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500' ?>"><?= (int) $row['is_published'] === 1 ? 'เผยแพร่' : 'ฉบับร่าง' ?></span><?php if ((int) $row['is_featured'] === 1): ?><span class="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-700">หน้าแรก</span><?php endif; ?></div></td><td class="px-5 py-4"><div class="flex justify-end gap-2"><?php if ((int) $row['is_published'] === 1): ?><a href="<?= e(ecatalog_url($row, 'th')) ?>" target="_blank" class="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">ดูหน้า</a><?php endif; ?><a href="/admin/ecatalog/edit?id=<?= (int) $row['id'] ?>" class="rounded-xl bg-slate-100 px-3 py-2 text-xs font-bold">แก้ไข</a><form method="post" action="/admin/ecatalog/delete" onsubmit="return confirm('ยืนยันการลบ E-Catalog นี้?')"><?= csrf_field() ?><input type="hidden" name="id" value="<?= (int) $row['id'] ?>"><button class="rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-600">ลบ</button></form></div></td></tr><?php endforeach; ?><?php if (!$rows): ?><tr><td colspan="4" class="px-5 py-12 text-center text-slate-500">ไม่พบรายการ</td></tr><?php endif; ?></tbody></table></div></div>
        <?= pagination_html($total, $page, $perPage) ?>
        <?php
    });
}

function admin_ecatalog_form(?int $id = null): void
{
    require_admin();
    $row = $id ? find_row('ecatalogs', $id) : null;
    if ($id && !$row) {
        not_found();
    }
    admin_layout(($id ? 'แก้ไข' : 'เพิ่ม') . ' E-Catalog', function () use ($row, $id): void {
        ?>
        <form method="post" enctype="multipart/form-data" action="/admin/ecatalog/save" class="space-y-6">
            <?= csrf_field() ?><input type="hidden" name="id" value="<?= (int) ($row['id'] ?? 0) ?>">
            <?php if ($id): ?>
                <div class="rounded-[1.5rem] border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
                    <p class="font-extrabold">กำลังแก้ไข E-Catalog รายการ #<?= (int) $id ?></p>
                    <p class="mt-1">การบันทึกหน้านี้จะเปลี่ยนเล่มเดิม รวมถึงหน้า URL และลิงก์ย่อที่แชร์ไปแล้ว หากเป็นหนังสือคนละเล่ม ให้สร้างรายการใหม่แทน</p>
                    <a class="mt-3 inline-flex font-extrabold underline" href="/admin/ecatalog/new">+ เพิ่ม E-Catalog เป็นเล่มใหม่</a>
                </div>
            <?php endif; ?>
            <section class="rounded-[1.5rem] bg-white p-5 shadow-sm sm:p-6"><h2 class="text-lg font-extrabold">ข้อมูล E-Catalog</h2><div class="mt-5 grid gap-5 md:grid-cols-2"><?= input('title', 'ชื่อภาษาไทย *', $row['title'] ?? '') ?><?= input('title_en', 'ชื่อภาษาอังกฤษ', $row['title_en'] ?? '') ?><?= input('slug', 'Slug URL ภาษาไทย', $row['slug'] ?? '') ?><?= input('slug_en', 'Slug URL ภาษาอังกฤษ', $row['slug_en'] ?? '') ?><?= textarea('description', 'รายละเอียดภาษาไทย', $row['description'] ?? '', 'md:col-span-2') ?><?= textarea('description_en', 'รายละเอียดภาษาอังกฤษ', $row['description_en'] ?? '', 'md:col-span-2') ?><?= input('client_name', 'ชื่อลูกค้า', $row['client_name'] ?? '') ?><?= input('client_name_en', 'ชื่อลูกค้า EN', $row['client_name_en'] ?? '') ?><?= input('category', 'หมวดหมู่', $row['category'] ?? '') ?><?= input('category_en', 'หมวดหมู่ EN', $row['category_en'] ?? '') ?><?= input('publication_year', 'ปีเผยแพร่', $row['publication_year'] ?? date('Y'), 'number') ?><?= input('published_at', 'วันที่เผยแพร่', $row['published_at'] ?? date('Y-m-d'), 'date') ?><?= input('book_url', 'URL หนังสือภายนอก (ใช้เมื่อไม่มี PDF)', $row['book_url'] ?? '', 'url') ?><div><label class="admin-label">ลำดับการแสดง</label><input class="admin-field" type="number" name="sort_order" value="<?= (int) ($row['sort_order'] ?? 0) ?>"></div><div class="md:col-span-2 grid gap-4 sm:grid-cols-2"><?= checkbox('is_published', 'เผยแพร่บนหน้าบ้าน', (int) ($row['is_published'] ?? 0)) ?><?= checkbox('is_featured', 'แสดงเป็นรายการแนะนำหน้าแรก', (int) ($row['is_featured'] ?? 0)) ?></div></div></section>
            <?= image_input('cover_image', 'รูปหน้าปกหนังสือ E-Catalog (แนะนำภาพแนวตั้งแบบ A4 เช่น 1414 × 2000 px)', $row['cover_image_path'] ?? null) ?>
            <?php if (!empty($row['cover_image_path'])): ?><label class="flex items-center gap-3 rounded-2xl bg-white p-4 text-sm font-bold text-slate-700"><input type="checkbox" name="remove_cover" value="1">ลบรูปปกเดิมและใช้ปกแบบจำลองอัตโนมัติ (หากเลือกไฟล์ใหม่ จะใช้ไฟล์ใหม่แทน)</label><?php endif; ?>
            <section class="rounded-[1.5rem] bg-white p-5 shadow-sm sm:p-6"><div class="flex items-start gap-3"><span class="grid h-11 w-11 place-items-center rounded-2xl bg-red-50 text-red-600"><i data-lucide="file-text" class="h-5 w-5"></i></span><div><h2 class="text-lg font-extrabold">ไฟล์ PDF สำหรับเปิดอ่านบนเว็บ</h2><p class="mt-1 text-sm leading-6 text-slate-500">อัปโหลด PDF แล้วระบบจะเปิดอ่าน/พลิกหน้าบนเว็บเราเองและให้ดาวน์โหลดได้ · สูงสุด 200 MB · หากมีทั้ง PDF และ URL ภายนอก ระบบจะเลือก PDF</p></div></div><?php if (!empty($row['pdf_path'])): ?><div class="mt-4 flex items-center justify-between rounded-2xl bg-slate-50 px-4 py-3 text-sm"><span class="font-bold text-slate-600">มีไฟล์ PDF อยู่แล้ว</span><label class="flex items-center gap-2 text-red-600"><input type="checkbox" name="remove_pdf" value="1">ลบไฟล์เดิม</label></div><?php endif; ?><input class="admin-field mt-5" type="file" name="pdf_file" accept="application/pdf,.pdf"><p class="mt-2 text-xs text-slate-500">ถ้าเลือกไฟล์ใหม่ ระบบจะใช้ไฟล์ใหม่แทน แม้เลือก “ลบไฟล์เดิม” ไว้</p></section>
            <section class="rounded-[1.5rem] bg-white p-5 shadow-sm sm:p-6"><h2 class="text-lg font-extrabold">SEO รายเล่ม</h2><div class="mt-5 grid gap-5 md:grid-cols-2"><?= input('seo_focus_keyphrase', 'Focus keyphrase TH', $row['seo_focus_keyphrase'] ?? '') ?><?= input('seo_focus_keyphrase_en', 'Focus keyphrase EN', $row['seo_focus_keyphrase_en'] ?? '') ?><?= input('seo_title', 'SEO title TH', $row['seo_title'] ?? '') ?><?= input('seo_title_en', 'SEO title EN', $row['seo_title_en'] ?? '') ?><?= textarea('meta_description', 'Meta description TH', $row['meta_description'] ?? '', 'md:col-span-2') ?><?= textarea('meta_description_en', 'Meta description EN', $row['meta_description_en'] ?? '', 'md:col-span-2') ?></div></section>
            <?php if ($id): ?><label class="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-950"><input class="mt-1" type="checkbox" name="confirm_existing_catalog" value="1" required>ฉันยืนยันว่าต้องการอัปเดตเล่มเดิม (#<?= (int) $id ?>) ไม่ใช่สร้าง E-Catalog เล่มใหม่</label><?php endif; ?>
            <div class="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end"><a href="/admin/ecatalog" class="rounded-2xl bg-slate-100 px-5 py-3 text-center text-sm font-extrabold text-slate-700">ยกเลิก</a><button class="rounded-2xl bg-slate-950 px-6 py-3 text-sm font-extrabold text-white hover:bg-coral"><?= $id ? 'บันทึกการแก้ไขเล่มเดิม #' . (int) $id : 'สร้าง E-Catalog เล่มใหม่' ?></button></div>
        </form>
        <?php
    });
}

function normalize_ecatalog_url(string $url): string
{
    $url = trim($url);
    if ($url === '') {
        return '';
    }
    $parts = parse_url($url);
    if (!filter_var($url, FILTER_VALIDATE_URL) || !in_array(strtolower((string) ($parts['scheme'] ?? '')), ['http', 'https'], true)) {
        throw new RuntimeException('URL หนังสือต้องเป็น http หรือ https ที่ถูกต้อง');
    }
    return $url;
}

function store_ecatalog_pdf(string $field, ?string $current): ?string
{
    $file = $_FILES[$field] ?? null;
    if (!$file || ($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
        return $current;
    }
    if (($file['error'] ?? UPLOAD_ERR_OK) !== UPLOAD_ERR_OK) {
        throw new RuntimeException('อัปโหลด PDF ไม่สำเร็จ กรุณาตรวจขนาดไฟล์และลองใหม่');
    }
    if ((int) ($file['size'] ?? 0) > ECATALOG_PDF_MAX_BYTES) {
        throw new RuntimeException('ไฟล์ PDF ต้องมีขนาดไม่เกิน 200 MB');
    }
    $tmp = (string) $file['tmp_name'];
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($tmp);
    $header = file_get_contents($tmp, false, null, 0, 5);
    if (!in_array($mime, ['application/pdf', 'application/x-pdf'], true) || $header !== '%PDF-') {
        throw new RuntimeException('รองรับเฉพาะไฟล์ PDF ที่ถูกต้องเท่านั้น');
    }
    $dir = __DIR__ . '/storage/ecatalog-pdfs';
    if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
        throw new RuntimeException('ไม่สามารถสร้างพื้นที่เก็บ PDF ได้');
    }
    $name = date('YmdHis') . '-' . bin2hex(random_bytes(8)) . '.pdf';
    if (!move_uploaded_file($tmp, $dir . '/' . $name)) {
        throw new RuntimeException('ไม่สามารถบันทึกไฟล์ PDF ได้');
    }
    return 'ecatalog-pdfs/' . $name;
}

function delete_ecatalog_file(?string $relative, string $baseDir): void
{
    if (!$relative) {
        return;
    }
    $base = realpath($baseDir);
    $file = realpath($baseDir . '/' . basename($relative));
    if ($base && $file && str_starts_with($file, $base . DIRECTORY_SEPARATOR) && is_file($file)) {
        @unlink($file);
        if (basename($baseDir) === 'uploads') {
            $key = substr(sha1(basename($file)), 0, 12);
            foreach ([480, 960] as $width) {
                $variant = $base . '/responsive/' . $key . '-' . $width . '.webp';
                if (is_file($variant)) @unlink($variant);
            }
        }
    }
}

function save_ecatalog(): void
{
    require_admin();
    verify_csrf();
    $id = (int) ($_POST['id'] ?? 0);
    $existing = $id ? find_row('ecatalogs', $id) : null;
    if ($id && !$existing) {
        not_found();
    }
    if ($existing && !isset($_POST['confirm_existing_catalog'])) {
        flash('โปรดยืนยันว่าต้องการแก้ไขเล่มเดิม หรือเลือกเพิ่ม E-Catalog เพื่อสร้างเล่มใหม่', 'error');
        redirect('/admin/ecatalog/edit?id=' . $id);
    }
    $title = trim((string) ($_POST['title'] ?? ''));
    if ($title === '') {
        flash('กรุณากรอกชื่อ E-Catalog ภาษาไทย', 'error');
        redirect($id ? '/admin/ecatalog/edit?id=' . $id : '/admin/ecatalog/new');
    }
    $newPdf = null;
    $newCover = null;
    try {
        $bookUrl = normalize_ecatalog_url((string) ($_POST['book_url'] ?? ''));
        $currentPdf = $existing['pdf_path'] ?? null;
        $currentCover = $existing['cover_image_path'] ?? null;
        $pdfUploadError = $_FILES['pdf_file']['error'] ?? UPLOAD_ERR_NO_FILE;
        $hasPdfUpload = $pdfUploadError !== UPLOAD_ERR_NO_FILE;
        if (!$hasPdfUpload && isset($_POST['remove_pdf']) && $bookUrl === '') {
            throw new RuntimeException('กรุณากรอก URL หนังสือหรืออัปโหลด PDF ก่อนลบไฟล์เดิม');
        }
        if (!$hasPdfUpload && !isset($_POST['remove_pdf']) && !$currentPdf && $bookUrl === '') {
            throw new RuntimeException('กรุณากรอก URL หนังสือหรืออัปโหลด PDF อย่างน้อยหนึ่งรายการ');
        }
        $slug = slugify(trim((string) ($_POST['slug'] ?? '')) ?: $title);
        $titleEn = trim((string) ($_POST['title_en'] ?? ''));
        $slugEnInput = trim((string) ($_POST['slug_en'] ?? ''));
        $slugEn = $slugEnInput !== '' ? slugify($slugEnInput) : ($titleEn !== '' ? slugify($titleEn) : null);
        if ($slugEn === $slug) {
            $slugEn = null;
        }
        $slugCheck = db()->prepare("SELECT COUNT(*) FROM ecatalogs WHERE id != ? AND (slug = ? OR slug = ? OR slug_en = ? OR slug_en = ?)");
        $slugCheck->execute([$id, $slug, $slugEn ?? $slug, $slug, $slugEn ?? $slug]);
        if ((int) $slugCheck->fetchColumn() > 0) {
            throw new RuntimeException('Slug ภาษาไทยหรือภาษาอังกฤษชนกับ E-Catalog ที่มีอยู่แล้ว');
        }
        $pdf = $hasPdfUpload ? store_ecatalog_pdf('pdf_file', null) : (isset($_POST['remove_pdf']) ? null : $currentPdf);
        if ($pdf && $pdf !== $currentPdf) {
            $newPdf = $pdf;
        }
        $hasCoverUpload = ($_FILES['cover_image']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE;
        $cover = upload_image('cover_image', $currentCover, 'ecatalog_cover');
        if (!$hasCoverUpload && isset($_POST['remove_cover'])) {
            $cover = null;
        }
        if ($cover && $cover !== $currentCover) {
            $newCover = $cover;
        }
        $values = [
            $title, $titleEn, $slug, $slugEn,
            trim((string) ($_POST['description'] ?? '')), trim((string) ($_POST['description_en'] ?? '')),
            trim((string) ($_POST['client_name'] ?? '')), trim((string) ($_POST['client_name_en'] ?? '')),
            trim((string) ($_POST['category'] ?? '')), trim((string) ($_POST['category_en'] ?? '')),
            max(1900, min(2200, (int) ($_POST['publication_year'] ?? date('Y')))),
            $cover, $bookUrl, $pdf,
            isset($_POST['is_published']) ? 1 : 0, isset($_POST['is_featured']) ? 1 : 0,
            (int) ($_POST['sort_order'] ?? 0), trim((string) ($_POST['published_at'] ?? date('Y-m-d'))),
            trim((string) ($_POST['seo_focus_keyphrase'] ?? '')), trim((string) ($_POST['seo_focus_keyphrase_en'] ?? '')),
            trim((string) ($_POST['seo_title'] ?? '')), trim((string) ($_POST['seo_title_en'] ?? '')),
            trim((string) ($_POST['meta_description'] ?? '')), trim((string) ($_POST['meta_description_en'] ?? '')),
        ];
        db()->beginTransaction();
        if ($id) {
            $stmt = db()->prepare("UPDATE ecatalogs SET title=?, title_en=?, slug=?, slug_en=?, description=?, description_en=?, client_name=?, client_name_en=?, category=?, category_en=?, publication_year=?, cover_image_path=?, book_url=?, pdf_path=?, is_published=?, is_featured=?, sort_order=?, published_at=?, seo_focus_keyphrase=?, seo_focus_keyphrase_en=?, seo_title=?, seo_title_en=?, meta_description=?, meta_description_en=?, updated_at=CURRENT_TIMESTAMP WHERE id=?");
            $stmt->execute([...$values, $id]);
        } else {
            $stmt = db()->prepare("INSERT INTO ecatalogs (title, title_en, slug, slug_en, description, description_en, client_name, client_name_en, category, category_en, publication_year, cover_image_path, book_url, pdf_path, is_published, is_featured, sort_order, published_at, seo_focus_keyphrase, seo_focus_keyphrase_en, seo_title, seo_title_en, meta_description, meta_description_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
            $stmt->execute($values);
            $id = (int) db()->lastInsertId();
        }
        db()->commit();
        if ($existing && $currentPdf && $pdf !== $currentPdf) {
            delete_ecatalog_file($currentPdf, __DIR__ . '/storage/ecatalog-pdfs');
        }
        if ($existing && $currentCover && $cover !== $currentCover && str_starts_with((string) $currentCover, '/uploads/')) {
            delete_ecatalog_file(basename((string) $currentCover), __DIR__ . '/uploads');
        }
    } catch (Throwable $error) {
        if (db()->inTransaction()) {
            db()->rollBack();
        }
        if ($newPdf) {
            delete_ecatalog_file($newPdf, __DIR__ . '/storage/ecatalog-pdfs');
        }
        if ($newCover && str_starts_with($newCover, '/uploads/')) {
            delete_ecatalog_file(basename($newCover), __DIR__ . '/uploads');
        }
        $message = $error instanceof PDOException
            ? ((str_contains(strtolower($error->getMessage()), 'unique') || str_contains(strtolower($error->getMessage()), 'duplicate')) ? 'Slug นี้ถูกใช้งานแล้ว กรุณาเปลี่ยน Slug' : 'บันทึกฐานข้อมูลไม่สำเร็จ')
            : ($error instanceof RuntimeException ? $error->getMessage() : 'บันทึก E-Catalog ไม่สำเร็จ');
        flash($message, 'error');
        redirect($id ? '/admin/ecatalog/edit?id=' . $id : '/admin/ecatalog/new');
    }
    flash('บันทึก E-Catalog เรียบร้อยแล้ว');
    redirect('/admin/ecatalog');
}

function delete_ecatalog(): void
{
    require_admin();
    verify_csrf();
    $id = (int) ($_POST['id'] ?? 0);
    $catalog = find_row('ecatalogs', $id);
    if ($catalog) {
        db()->prepare("DELETE FROM ecatalogs WHERE id = ?")->execute([$id]);
        delete_ecatalog_file($catalog['pdf_path'] ?? null, __DIR__ . '/storage/ecatalog-pdfs');
        if (str_starts_with((string) ($catalog['cover_image_path'] ?? ''), '/uploads/')) {
            delete_ecatalog_file(basename((string) $catalog['cover_image_path']), __DIR__ . '/uploads');
        }
        flash('ลบ E-Catalog เรียบร้อยแล้ว');
    }
    redirect('/admin/ecatalog');
}

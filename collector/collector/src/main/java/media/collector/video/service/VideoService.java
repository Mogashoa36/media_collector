package media.collector.video.service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import media.collector.collection.service.CollectionGroupingService;
import media.collector.exception.DuplicateVideoException;
import media.collector.exception.ResourceNotFoundException;
import media.collector.video.dto.CreateVideoRequest;
import media.collector.video.dto.PageResponse;
import media.collector.video.dto.UpdateVideoRequest;
import media.collector.video.dto.VideoResponse;
import media.collector.video.entity.Video;
import media.collector.video.repository.VideoRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Business logic for the video library.
 *
 * <p>Controllers stay thin and the persistence model never leaks out of here:
 * every method returns a {@link VideoResponse} produced inside the transaction,
 * which is also what guarantees the lazily loaded collection membership is
 * initialised before serialisation.
 *
 * <p>Two loggers narrate the save path so a single request reads top to bottom
 * in the terminal: {@code [SERVICE]} for the business steps and
 * {@code [DATABASE]} for the repository calls that back them. The database
 * lines live here rather than in a repository decorator because
 * {@link VideoRepository} is a Spring Data interface - decorating it would mean
 * re-implementing every generated query, which is exactly the duplication this
 * codebase avoids.
 *
 * <p>No media URL or title is ever written to the log: only record counts and
 * generated identifiers.
 */
@Service
@Transactional(readOnly = true)
public class VideoService {

    private static final Logger log = LoggerFactory.getLogger("SERVICE");

    private static final Logger databaseLog = LoggerFactory.getLogger("DATABASE");

    /** Upper bound on page size so a client cannot ask for the whole table. */
    private static final int MAX_PAGE_SIZE = 200;

    private final VideoRepository videos;

    private final CollectionGroupingService grouping;

    public VideoService(VideoRepository videos, CollectionGroupingService grouping) {
        this.videos = videos;
        this.grouping = grouping;
    }

    /** Newest first, every saved video. Prefer {@link #search} for large libraries. */
    public List<VideoResponse> findAll() {
        log.info("[SERVICE] Fetching all videos");
        databaseLog.info("[DATABASE] Querying Video records");
        List<Video> found = videos.findAllByOrderBySavedAtDesc();
        databaseLog.info("[DATABASE] Query completed - records: {}", found.size());
        List<VideoResponse> responses = found.stream().map(VideoResponse::from).toList();
        log.info("[SERVICE] Retrieved {} videos", responses.size());
        return responses;
    }

    public VideoResponse findById(String id) {
        log.info("[SERVICE] Starting getVideo - ID: {}", id);
        return VideoResponse.from(require(id));
    }

    @Transactional
    public VideoResponse create(CreateVideoRequest request) {
        log.info("[SERVICE] Starting createVideo");
        String url = request.url().trim();
        // Duplicate detection lives here rather than in the client: the extension
        // can be offline or stale, and every write must pass through this check.
        // A duplicate answers 409 with the stored record attached, so the caller
        // can offer "update instead" without a second round trip.
        databaseLog.info("[DATABASE] Checking for an existing Video with the same URL");
        VideoResponse existing = videos.findFirstByUrl(url)
                .map(VideoResponse::from)
                .orElse(null);
        if (existing != null) {
            log.info("[SERVICE] Duplicate video rejected - already stored as ID: {}", existing.id());
            throw new DuplicateVideoException("This video is already saved: " + existing.title(), existing);
        }
        // Bean Validation has already rejected a blank/oversized field with a
        // 400, so reaching this point means the payload is structurally sound.
        log.info("[SERVICE] Video URL validated");

        String title = request.title().trim();
        // Automatic grouping may only ADD a collection name. The collections on the
        // request are the user's own filing: they are kept, in their original order,
        // and are never renamed or dropped - a video may sit in both a manual
        // folder and the group its title implies.
        List<String> collections = new ArrayList<>(distinct(request.collections()));
        grouping.detectCollectionFor(title).ifPresent(automatic -> {
            if (!containsIgnoringCase(collections, automatic)) {
                log.info("[SERVICE] Adding automatically detected collection");
                collections.add(automatic);
            }
        });

        log.info("[SERVICE] Saving video");
        Video video = new Video(
                UUID.randomUUID().toString(),
                title,
                url,
                request.thumbnail(),
                request.platform().trim(),
                Instant.now(),
                false,
                collections);
        databaseLog.info("[DATABASE] Saving Video entity");
        VideoResponse saved = VideoResponse.from(videos.save(video));
        databaseLog.info("[DATABASE] INSERT completed - ID: {}", saved.id());
        log.info("[SERVICE] Video saved - ID: {}", saved.id());
        return saved;
    }

    /**
     * Case-insensitive membership test.
     *
     * <p>Grouping reuses an existing collection's spelling, so without this a user
     * who had already filed the video under "funny cats" by hand would end up with
     * both spellings on one record.
     */
    private static boolean containsIgnoringCase(List<String> values, String candidate) {
        return values.stream().anyMatch(value -> value.equalsIgnoreCase(candidate));
    }

    /** Applies a partial update; {@code null} fields on the request are left untouched. */
    @Transactional
    public VideoResponse update(String id, UpdateVideoRequest request) {
        Video video = require(id);
        if (request.title() != null) {
            video.setTitle(request.title().trim());
        }
        if (request.url() != null) {
            String newUrl = request.url().trim();
            // Same rule as create(): one stored record per URL.
            VideoResponse clash = videos.findFirstByUrl(newUrl)
                    .filter(other -> !other.getId().equals(video.getId()))
                    .map(VideoResponse::from)
                    .orElse(null);
            if (clash != null) {
                throw new DuplicateVideoException("This video is already saved: " + clash.title(), clash);
            }
            video.setUrl(newUrl);
        }
        if (request.thumbnail() != null) {
            video.setThumbnail(request.thumbnail().trim());
        }
        if (request.platform() != null) {
            video.setPlatform(request.platform().trim());
        }
        if (request.favorite() != null) {
            video.setFavorite(request.favorite());
        }
        if (request.collections() != null) {
            video.setCollections(distinct(request.collections()));
        }
        return VideoResponse.from(videos.save(video));
    }

    @Transactional
    public VideoResponse toggleFavorite(String id) {
        Video video = require(id);
        video.setFavorite(!video.isFavorite());
        return VideoResponse.from(videos.save(video));
    }

    @Transactional
    public void delete(String id) {
        videos.delete(require(id));
    }

    private Video require(String id) {
        return videos.findById(id).orElseThrow(() -> ResourceNotFoundException.video(id));
    }

    /**
     * Paginated, optionally filtered lookup.
     *
     * <p>Pages on identifiers first and then hydrates one page worth of rows in a
     * single fetch-joined query — see {@link VideoRepository#searchIds}. The result
     * order follows the requested {@code Pageable} sort.
     */
    public PageResponse<VideoResponse> search(String query, String platform, Boolean favorite,
            String collection, Pageable pageable) {
        Pageable safePageable = clamp(pageable);
        log.info("[SERVICE] Starting search - page: {}, size: {}", safePageable.getPageNumber(), safePageable.getPageSize());
        databaseLog.info("[DATABASE] Querying Video identifiers for the requested page");
        Page<String> ids = videos.searchIds(likePattern(query), blankToNull(platform), favorite,
                blankToNull(collection), safePageable);
        if (ids.isEmpty()) {
            databaseLog.info("[DATABASE] Query completed - records: 0");
            log.info("[SERVICE] Retrieved 0 videos");
            return PageResponse.from(Page.empty(safePageable));
        }

        Map<String, Video> byId = new LinkedHashMap<>();
        for (Video video : videos.findAllByIdIn(ids.getContent())) {
            byId.put(video.getId(), video);
        }
        databaseLog.info("[DATABASE] Query completed - records: {}", byId.size());
        // Restore the page's sort order: findAllByIdIn gives no ordering guarantee.
        List<VideoResponse> content = ids.getContent().stream()
                .map(byId::get)
                .filter(Objects::nonNull)
                .map(VideoResponse::from)
                .toList();
        log.info("[SERVICE] Retrieved {} videos ({} total matching)", content.size(), ids.getTotalElements());

        return new PageResponse<>(
                content,
                ids.getNumber(),
                ids.getSize(),
                ids.getTotalElements(),
                ids.getTotalPages(),
                ids.isFirst(),
                ids.isLast());
    }

    private static Pageable clamp(Pageable pageable) {
        if (pageable.getPageSize() > MAX_PAGE_SIZE) {
            return PageRequest.of(pageable.getPageNumber(), MAX_PAGE_SIZE, pageable.getSort());
        }
        return pageable;
    }

    /**
     * Case-insensitive substring match, prepared as a LIKE pattern.
     *
     * <p>Wildcard characters typed by the user are escaped so they are matched
     * literally. Without this, searching for {@code %} built the pattern
     * {@code %%%}, which matches every row, and {@code _} matched any single
     * character - so the search box silently returned the whole library instead
     * of the intended subset. The backslash is doubled as well, otherwise a
     * literal backslash in a title would escape the following character.
     */
    private static String likePattern(String query) {
        String trimmed = query == null ? "" : query.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        String escaped = trimmed.toLowerCase()
                .replace("\\", "\\\\")
                .replace("%", "\\%")
                .replace("_", "\\_");
        return "%" + escaped + "%";
    }

    private static String blankToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    /**
     * Trims, drops blanks and de-duplicates a list of collection names.
     *
     * <p>Null-safe on purpose: {@code collections} is optional on the request, so a
     * client that omits it entirely sends null. That used to reach
     * {@link Video}'s constructor, which tolerates null; routing it through here
     * first means this has to absorb it too, or a perfectly valid create with no
     * collections would fail.
     */
    private static List<String> distinct(List<String> values) {
        if (values == null) {
            return List.of();
        }
        return values.stream()
                .filter(Objects::nonNull)
                .map(String::trim)
                .filter(value -> !value.isEmpty())
                .distinct()
                .toList();
    }
}
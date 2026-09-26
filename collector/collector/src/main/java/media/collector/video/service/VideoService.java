package media.collector.video.service;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import media.collector.exception.DuplicateVideoException;
import media.collector.exception.ResourceNotFoundException;
import media.collector.video.dto.CreateVideoRequest;
import media.collector.video.dto.PageResponse;
import media.collector.video.dto.UpdateVideoRequest;
import media.collector.video.dto.VideoResponse;
import media.collector.video.entity.Video;
import media.collector.video.repository.VideoRepository;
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
 */
@Service
@Transactional(readOnly = true)
public class VideoService {

    /** Upper bound on page size so a client cannot ask for the whole table. */
    private static final int MAX_PAGE_SIZE = 200;

    private final VideoRepository videos;

    public VideoService(VideoRepository videos) {
        this.videos = videos;
    }

    /** Newest first, every saved video. Prefer {@link #search} for large libraries. */
    public List<VideoResponse> findAll() {
        return videos.findAllByOrderBySavedAtDesc().stream().map(VideoResponse::from).toList();
    }

    public VideoResponse findById(String id) {
        return VideoResponse.from(require(id));
    }

    @Transactional
    public VideoResponse create(CreateVideoRequest request) {
        String url = request.url().trim();
        // Duplicate detection lives here rather than in the client: the extension
        // can be offline or stale, and every write must pass through this check.
        // A duplicate answers 409 with the stored record attached, so the caller
        // can offer "update instead" without a second round trip.
        VideoResponse existing = videos.findFirstByUrl(url)
                .map(VideoResponse::from)
                .orElse(null);
        if (existing != null) {
            throw new DuplicateVideoException("This video is already saved: " + existing.title(), existing);
        }
        Video video = new Video(
                UUID.randomUUID().toString(),
                request.title().trim(),
                url,
                request.thumbnail(),
                request.platform().trim(),
                Instant.now(),
                false,
                request.collections());
        return VideoResponse.from(videos.save(video));
    }

    /** Applies a partial update; {@code null} fields on the request are left untouched. */
    @Transactional
    public VideoResponse update(String id, UpdateVideoRequest request) {
        Video video = require(id);
        if (request.title() != null) {
            video.setTitle(request.title().trim());
        }
        if (request.url() != null) {
            video.setUrl(request.url().trim());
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
        Page<String> ids = videos.searchIds(likePattern(query), blankToNull(platform), favorite,
                blankToNull(collection), safePageable);
        if (ids.isEmpty()) {
            return PageResponse.from(Page.empty(safePageable));
        }

        Map<String, Video> byId = new LinkedHashMap<>();
        for (Video video : videos.findAllByIdIn(ids.getContent())) {
            byId.put(video.getId(), video);
        }
        // Restore the page's sort order: findAllByIdIn gives no ordering guarantee.
        List<VideoResponse> content = ids.getContent().stream()
                .map(byId::get)
                .filter(Objects::nonNull)
                .map(VideoResponse::from)
                .toList();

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

    private static List<String> distinct(List<String> values) {
        return values.stream()
                .filter(Objects::nonNull)
                .map(String::trim)
                .filter(value -> !value.isEmpty())
                .distinct()
                .toList();
    }
}
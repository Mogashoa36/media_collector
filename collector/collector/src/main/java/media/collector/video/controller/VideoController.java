package media.collector.video.controller;

import jakarta.validation.Valid;
import java.util.List;
import media.collector.video.dto.CreateVideoRequest;
import media.collector.video.dto.PageResponse;
import media.collector.video.dto.UpdateVideoRequest;
import media.collector.video.dto.VideoResponse;
import media.collector.video.service.VideoService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * HTTP surface for the video library. Request/response shaping only — all
 * business rules live in {@link VideoService}.
 *
 * <p>Writes a short {@code [CONTROLLER]} line per operation so the terminal
 * shows which call is being served. Only identifiers and counts are logged —
 * never a URL, a title or a request body, since those are user content.
 */
@RestController
@RequestMapping("/api/videos")
public class VideoController {

    private static final Logger log = LoggerFactory.getLogger("CONTROLLER");

    private final VideoService videos;

    public VideoController(VideoService videos) {
        this.videos = videos;
    }

    /** Every saved video, newest first. */
    @GetMapping
    public List<VideoResponse> getVideos() {
        log.info("[CONTROLLER] Fetching videos");
        List<VideoResponse> found = videos.findAll();
        log.info("[CONTROLLER] Returning {} videos", found.size());
        return found;
    }

    /**
     * Paginated, optionally filtered alternative to {@link #getVideos()} for
     * libraries large enough that serialising everything is wasteful.
     *
     * @param query free-text match against title and platform
     * @param sort {@code savedAt} (default) or {@code title}
     * @param direction {@code ASC} or {@code DESC}
     */
    @GetMapping("/search")
    public PageResponse<VideoResponse> searchVideos(
            @RequestParam(required = false) String query,
            @RequestParam(required = false) String platform,
            @RequestParam(required = false) Boolean favorite,
            @RequestParam(required = false) String collection,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(defaultValue = "savedAt") String sort,
            @RequestParam(defaultValue = "DESC") Sort.Direction direction) {
        Sort.Direction safeDirection = direction == null ? Sort.Direction.DESC : direction;
        String property = "title".equalsIgnoreCase(sort) ? "title" : "savedAt";
        return videos.search(query, platform, favorite, collection,
                PageRequest.of(Math.max(page, 0), size, Sort.by(safeDirection, property)));
    }

    @GetMapping("/{id}")
    public VideoResponse getVideo(@PathVariable String id) {
        return videos.findById(id);
    }

    @PostMapping
    public ResponseEntity<VideoResponse> saveVideo(@Valid @RequestBody CreateVideoRequest request) {
        log.info("[CONTROLLER] Request received for POST /api/videos");
        log.info("[CONTROLLER] Creating video");
        VideoResponse created = videos.create(request);
        log.info("[CONTROLLER] Video created successfully - ID: {}", created.id());
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @PatchMapping("/{id}")
    public VideoResponse updateVideo(@PathVariable String id, @Valid @RequestBody UpdateVideoRequest request) {
        return videos.update(id, request);
    }

    @PatchMapping("/{id}/favorite")
    public VideoResponse toggleFavorite(@PathVariable String id) {
        return videos.toggleFavorite(id);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteVideo(@PathVariable String id) {
        videos.delete(id);
        return ResponseEntity.noContent().build();
    }
}
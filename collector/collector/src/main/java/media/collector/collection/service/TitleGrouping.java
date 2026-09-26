package media.collector.collection.service;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;

/**
 * Title rules for automatic collection grouping.
 *
 * <p>A group is identified by the <em>first two significant words</em> of a title,
 * so that a run of related videos converges on one name:
 *
 * <pre>
 *   "Funny Cats Playing Outside"  \
 *   "Funny Cats Sleeping"          >  "Funny Cats"
 *   "Funny Cats Compilation"      /
 * </pre>
 *
 * <p>Requiring two words is what keeps unrelated videos apart. "Amazing Cats" and
 * "Amazing Dogs" share a first word but produce two different keys, so they never
 * group; only a genuine two-word overlap ("Amazing Nature Documentary" /
 * "Amazing Nature Wildlife") matches.
 *
 * <p>Pure functions only - no persistence, no Spring - so the matching rules can be
 * unit tested directly and reused by any caller.
 */
public final class TitleGrouping {

    /**
     * Words that carry no identifying meaning and must never count toward a key.
     *
     * <p>The first nine are the ones the product brief calls out. The rest are the
     * same class of function word, and are included for one reason: a determiner
     * that survives becomes the collection name. Leaving "With" in would produce a
     * collection literally called "With Cats", which is worse than missing a
     * grouping opportunity. The set is deliberately conservative - widening it
     * further can only ever reduce grouping, never mis-group.
     */
    private static final Set<String> STOP_WORDS = Set.of(
            "the", "a", "an", "and", "of", "to", "in", "on", "for",
            "with", "at", "by", "from", "as", "is", "are", "was", "were", "be",
            "this", "that", "these", "those", "my", "your", "our", "their",
            "it", "its", "but", "or", "so", "if", "we", "you", "they");

    /** Number of leading significant words that form the grouping key. */
    public static final int KEY_WORDS = 2;

    /**
     * Tokens shorter than this are dropped. A one-character "word" in a title is
     * initialism noise ("R", "x"), and letting one into a two-word key would make
     * the resulting collection name meaningless.
     */
    private static final int MIN_WORD_LENGTH = 2;

    private TitleGrouping() {
    }

    /**
     * Splits a title into comparable words: lower-cased, stripped of punctuation
     * and accents, with stop words and one-character noise removed.
     *
     * <p>Accents are folded rather than dropped so "Café" and "Cafe" - which a
     * user may type inconsistently across titles - compare equal, while the
     * letter itself survives.
     */
    public static List<String> significantWords(String title) {
        if (title == null || title.isBlank()) {
            return List.of();
        }
        // NFD splits "é" into "e" + combining accent, so the marks can be removed
        // without a per-language table.
        String folded = Normalizer.normalize(title, Normalizer.Form.NFD)
                .replaceAll("\\p{InCombiningDiacriticalMarks}+", "");
        // Anything that is not a letter or a digit becomes a separator. This is
        // what makes "Funny-Cats: Part 2" and "Funny Cats" agree.
        String separated = folded.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]+", " ");

        List<String> words = new ArrayList<>();
        for (String token : separated.trim().split("\\s+")) {
            if (token.length() < MIN_WORD_LENGTH) {
                continue;
            }
            if (STOP_WORDS.contains(token)) {
                continue;
            }
            words.add(token);
        }
        return List.copyOf(words);
    }

    /**
     * The grouping key for a title: its first two significant words, lower-cased
     * and space-joined.
     *
     * <p>Empty when the title does not contain {@link #KEY_WORDS} significant words,
     * because a single shared word is explicitly not enough to form a collection.
     * Callers treat empty as "do not group this video".
     */
    public static Optional<String> groupingKey(String title) {
        List<String> words = significantWords(title);
        if (words.size() < KEY_WORDS) {
            return Optional.empty();
        }
        return Optional.of(String.join(" ", words.subList(0, KEY_WORDS)));
    }

    /**
     * Human-readable collection name for a title, keeping the author's capitalisation.
     *
     * <p>"funny cats playing outside" and "Funny Cats Sleeping" both yield
     * "Funny Cats", so a group has one stable, readable name rather than whatever
     * case the first video happened to arrive in. The name is only a
     * <em>proposal</em>: the caller must still reuse an existing collection instead
     * of creating a near-duplicate of it.
     */
    public static Optional<String> proposedName(String title) {
        List<String> words = significantWords(title);
        if (words.size() < KEY_WORDS) {
            return Optional.empty();
        }
        StringBuilder name = new StringBuilder();
        for (String word : words.subList(0, KEY_WORDS)) {
            if (name.length() > 0) {
                name.append(' ');
            }
            name.append(capitalize(word));
        }
        return Optional.of(name.toString());
    }

    private static String capitalize(String word) {
        return Character.toUpperCase(word.charAt(0)) + word.substring(1);
    }

    /**
     * True when two titles are meant to land in the same collection.
     *
     * <p>Written as two named locals on purpose. Chaining
     * {@code groupingKey(left).filter(groupingKey(right)::equals)} looks equivalent
     * but is not: an unbound {@code equals} binds to its <em>receiver's</em> type,
     * so that predicate silently calls {@link Optional#equals(Object)} - comparing
     * an {@code Optional} to a {@code String}, which is always false.
     */
    public static boolean sharesGroupingKey(String left, String right) {
        Optional<String> leftKey = groupingKey(left);
        return leftKey.isPresent() && leftKey.equals(groupingKey(right));
    }
}

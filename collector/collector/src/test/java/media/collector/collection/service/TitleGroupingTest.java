package media.collector.collection.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

/**
 * The rules that decide which videos belong together.
 *
 * <p>These are the examples the feature is defined by, written down as assertions
 * so a future change to the stop-word list or the key length has to be a
 * deliberate edit rather than a surprise in someone's library.
 */
class TitleGroupingTest {

    @Nested
    @DisplayName("tokenising a title")
    class Tokenising {

        @Test
        void lowerCasesAndDropsPunctuation() {
            assertEquals(List.of("funny", "cats"), TitleGrouping.significantWords("Funny, Cats!"));
        }

        @Test
        void treatsAnySeparatorAsAWordBreak() {
            assertEquals(
                    TitleGrouping.significantWords("Funny Cats Playing"),
                    TitleGrouping.significantWords("Funny-Cats: Playing"));
        }

        @Test
        void removesStopWords() {
            assertEquals(List.of("cats"), TitleGrouping.significantWords("The Cats"));
        }

        @Test
        void removesEveryStopWordTheBriefLists() {
            List<String> words = TitleGrouping.significantWords("The a an and of to in on for Cats");

            assertEquals(List.of("cats"), words);
        }

        @Test
        void dropsSingleCharacterNoise() {
            assertEquals(List.of("cats"), TitleGrouping.significantWords("R Cats"));
        }

        @Test
        void foldsAccentsSoEquivalentSpellingsAgree() {
            assertEquals(
                    TitleGrouping.significantWords("Cafe Videos"),
                    TitleGrouping.significantWords("Café Videos"));
        }

        @Test
        void handlesMissingTitles() {
            assertEquals(List.of(), TitleGrouping.significantWords(null));
            assertEquals(List.of(), TitleGrouping.significantWords("   "));
            assertEquals(Optional.empty(), TitleGrouping.groupingKey(null));
        }
    }

    @Nested
    @DisplayName("building a grouping key")
    class Keys {

        @Test
        @DisplayName("the brief's example: three Funny Cats videos share one key")
        void matchingTitlesShareAKey() {
            List<String> titles = List.of(
                    "Funny Cats Playing Outside",
                    "Funny Cats Sleeping",
                    "Funny Cats Compilation");

            for (String title : titles) {
                assertEquals(Optional.of("funny cats"), TitleGrouping.groupingKey(title), title);
            }
        }

        @Test
        void ignoresCaseWhenMatching() {
            assertTrue(TitleGrouping.sharesGroupingKey("FUNNY CATS Sleeping", "funny cats playing"));
        }

        @Test
        @DisplayName("one shared word is not a group: Amazing Cats vs Amazing Dogs")
        void aSingleSharedWordDoesNotGroup() {
            assertFalse(TitleGrouping.sharesGroupingKey("Amazing Cats", "Amazing Dogs"));
        }

        @Test
        @DisplayName("the brief's second example: Amazing Nature does group")
        void twoSharedWordsGroup() {
            assertTrue(TitleGrouping.sharesGroupingKey(
                    "Amazing Nature Documentary", "Amazing Nature Wildlife"));
            assertEquals(Optional.of("amazing nature"),
                    TitleGrouping.groupingKey("Amazing Nature Mountains"));
        }

        @Test
        void needsTwoWordsToMakeAKey() {
            assertEquals(Optional.empty(), TitleGrouping.groupingKey("Amazing"));
            assertEquals(Optional.empty(), TitleGrouping.groupingKey("The Amazing"));
        }

        @Test
        @DisplayName("the key comes from the START of the title, not a later match")
        void keyIsAnchoredAtTheStart() {
            // Otherwise "Ten Funny Cats" would be swept into the "Funny Cats" group.
            assertFalse(TitleGrouping.sharesGroupingKey("Ten Funny Cats", "Funny Cats Sleeping"));
        }

        @Test
        void ignoresFillerWordsBeforeTheRealSubject() {
            assertTrue(TitleGrouping.sharesGroupingKey("The Funny Cats of Today", "Funny Cats"));
        }
    }

    @Nested
    @DisplayName("naming a group")
    class Naming {

        @Test
        void keepsReadableCapitalisation() {
            assertEquals(Optional.of("Funny Cats"),
                    TitleGrouping.proposedName("funny cats playing outside"));
        }

        @Test
        void namesEveryTitleInAGroupIdentically() {
            assertEquals(
                    TitleGrouping.proposedName("Funny Cats Playing Outside"),
                    TitleGrouping.proposedName("Funny Cats Sleeping"));
        }

        @Test
        void declinesToNameAGroupFromOneWord() {
            assertEquals(Optional.empty(), TitleGrouping.proposedName("Amazing"));
        }
    }
}

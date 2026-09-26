package media.collector.collection.entity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

import org.junit.jupiter.api.Test;

class CollectionTest {

    @Test
    void storesCollectionName() {
        Collection collection = new Collection("Favorites");

        assertEquals("Favorites", collection.getName());
    }

    @Test
    void collectionsWithTheSameNameAreEqual() {
        assertEquals(new Collection("Favorites"), new Collection("Favorites"));
        assertEquals(new Collection("Favorites").hashCode(), new Collection("Favorites").hashCode());
        assertNotEquals(new Collection("Favorites"), new Collection("Java"));
    }
}
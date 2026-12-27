import { purchasedItem } from './payments.service';

describe('purchasedItem', () => {
  it('keeps what the buyer bought and drops internal checkout details', () => {
    expect(
      purchasedItem({
        entity_type: 'course',
        entity_id: 'c1',
        item_title: 'Intro to Databases',
        course_slug: 'intro-to-databases',
        commission_percent: 15,
        coupon_reservation: 'r1',
      }),
    ).toEqual({
      type: 'course',
      id: 'c1',
      title: 'Intro to Databases',
      slug: 'intro-to-databases',
    });
  });

  it('copes with missing or malformed metadata', () => {
    expect(purchasedItem(null)).toEqual({
      type: null,
      id: null,
      title: null,
      slug: null,
    });
    expect(purchasedItem({ item_title: 42 }).title).toBeNull();
  });
});

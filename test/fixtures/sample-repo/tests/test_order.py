# module-level list
items = []

def test_first_adds():
    items.append(1)
    assert True

def test_second_asserts_empty():
    assert not items  # Fails if run after test_first_adds

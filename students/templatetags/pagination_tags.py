from django import template

register = template.Library()


@register.simple_tag(takes_context=True)
def page_url(context, page):
    """Build a ?page=N URL that keeps the current filters (search, status, ...)."""
    request = context.get('request')
    query = request.GET.copy() if request else {}
    query['page'] = page
    return '?' + query.urlencode()

<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
                xmlns:akn="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"
                xmlns:fo="http://www.w3.org/1999/XSL/Format"
                xmlns:exsl="http://exslt.org/common" xmlns:field="urn:indigo:fill-in"
                extension-element-prefixes="exsl" exclude-result-prefixes="akn exsl field">
  <xsl:include href="../_fill-in.xsl"/>

  <xsl:template match="akn:fillIn">
    <xsl:variable name="width"><xsl:call-template name="fill-in-width"/></xsl:variable>
    <xsl:variable name="flexible"><xsl:call-template name="fill-in-is-flexible"/></xsl:variable>
    <xsl:choose>
      <xsl:when test="normalize-space() or *">
        <xsl:choose>
          <xsl:when test="string($width) != ''">
            <xsl:variable name="rendered">
              <fo:inline-container inline-progression-dimension="{$width}" alignment-baseline="baseline">
                <xsl:call-template name="formatting-attributes"/>
                <fo:block start-indent="0" end-indent="0" text-indent="0" text-align="start" text-align-last="relative">
                  <xsl:call-template name="formatting-attributes"/>
                  <xsl:call-template name="fill-in-paragraph-content"/>
                </fo:block>
              </fo:inline-container>
            </xsl:variable>
            <xsl:variable name="field" select="exsl:node-set($rendered)"/>
            <xsl:choose>
              <xsl:when test="$field//fo:footnote">
                <!-- FOP silently drops footnote bodies inside inline-container
                     reference areas. Anchor the field as one footnote citation:
                     keep all visible references in place, and collect their
                     already-rendered bodies in source order outside the box.
                     An enclosing field repeats this lifting if fields nest. -->
                <fo:footnote>
                  <fo:inline><xsl:apply-templates select="$field/node()" mode="fill-in-note-reference"/></fo:inline>
                  <fo:footnote-body text-align-last="relative">
                    <xsl:apply-templates select="$field/node()" mode="fill-in-note-body"/>
                  </fo:footnote-body>
                </fo:footnote>
              </xsl:when>
              <xsl:otherwise><xsl:copy-of select="$field/node()"/></xsl:otherwise>
            </xsl:choose>
          </xsl:when>
          <xsl:otherwise><fo:inline><xsl:call-template name="formatting-attributes"/><xsl:apply-templates/></fo:inline></xsl:otherwise>
        </xsl:choose>
      </xsl:when>
      <xsl:when test="string($width) != ''">
        <fo:leader leader-pattern="dots" leader-length="{$width}"><xsl:call-template name="formatting-attributes"/></fo:leader>
      </xsl:when>
      <xsl:when test="string($flexible) != ''">
        <fo:leader leader-pattern="dots" leader-length.minimum="2em"
                   leader-length.optimum="2em" leader-length.maximum="100%" field:flexible="true">
          <xsl:call-template name="formatting-attributes"/>
        </fo:leader>
      </xsl:when>
      <xsl:otherwise>
        <fo:leader leader-pattern="dots" leader-length="2em"><xsl:call-template name="formatting-attributes"/></fo:leader>
      </xsl:otherwise>
    </xsl:choose>
  </xsl:template>

  <!-- Collect note bodies in tree order, retaining their inherited text
       properties through neutral blocks. Copying only body children loses
       b/i/link/field formatting; copying original containers would restore
       the unsupported reference areas and their layout constraints. -->
  <xsl:template match="fo:footnote-body" mode="fill-in-note-body">
    <fo:block><xsl:copy-of select="@*"/><xsl:copy-of select="node()"/></fo:block>
  </xsl:template>

  <xsl:template match="node()" mode="fill-in-note-body">
    <xsl:if test=".//fo:footnote-body">
      <xsl:variable name="properties" select="@font-family | @font-size | @font-weight | @font-style | @font-variant | @font-stretch | @color | @text-decoration | @line-height | @letter-spacing | @word-spacing | @language | @country | @hyphenate"/>
      <xsl:choose>
        <xsl:when test="$properties">
          <fo:block>
            <xsl:copy-of select="$properties"/>
            <xsl:apply-templates select="node()" mode="fill-in-note-body"/>
          </fo:block>
        </xsl:when>
        <xsl:otherwise><xsl:apply-templates select="node()" mode="fill-in-note-body"/></xsl:otherwise>
      </xsl:choose>
    </xsl:if>
  </xsl:template>

  <!-- Remove only the footnote wrapper/body from the inline citation. Its
       reference inline (including formatting) stays at the source position. -->
  <xsl:template match="fo:footnote" mode="fill-in-note-reference">
    <xsl:apply-templates select="fo:inline" mode="fill-in-note-reference"/>
  </xsl:template>

  <xsl:template match="@*|node()" mode="fill-in-note-reference">
    <xsl:copy><xsl:apply-templates select="@*|node()" mode="fill-in-note-reference"/></xsl:copy>
  </xsl:template>

  <xsl:template name="fill-in-inline-paragraph">
    <xsl:variable name="flexible"><xsl:call-template name="fill-in-has-flexible-fields"/></xsl:variable>
    <xsl:choose>
      <xsl:when test="string($flexible) != ''">
        <fo:block><xsl:call-template name="formatting-attributes"/><xsl:call-template name="fill-in-paragraph-content"/></fo:block>
      </xsl:when>
      <xsl:otherwise><xsl:apply-templates/></xsl:otherwise>
    </xsl:choose>
  </xsl:template>

  <!-- field:break is a private, temporary marker emitted by the akn:br
       template in _blocks.xsl when its line owner has flexible fields. Render
       AKN exactly once in its original context, then split the temporary FO at
       those markers, retaining inline formatting/links. This avoids re-running
       AKN templates on detached source fragments or changing position(),
       ancestor-based rules, and generated footnote IDs.

       A declared-width content field consumes its own markers before its FO
       reaches the outer paragraph. fill-in-fragment removes field:break and
       private field:* attributes: neither may reach final FO passed to FOP.
       Every paragraph/line-owner override that can contain flexible fields
       must call this helper (or fill-in-inline-paragraph for flattened prose),
       rather than applying children directly; otherwise the BR producer still
       emits markers but nothing consumes them. -->
  <xsl:template name="fill-in-paragraph-content">
    <xsl:param name="prefix"/>
    <xsl:variable name="flexible"><xsl:call-template name="fill-in-has-flexible-fields"/></xsl:variable>
    <xsl:choose>
      <xsl:when test="string($flexible) != ''">
        <xsl:variable name="rendered"><xsl:copy-of select="$prefix"/><xsl:apply-templates/></xsl:variable>
        <xsl:variable name="fragment" select="exsl:node-set($rendered)"/>
        <xsl:variable name="breaks" select="$fragment//field:break"/>
        <xsl:call-template name="fill-in-line">
          <xsl:with-param name="nodes" select="$fragment/node()"/>
          <xsl:with-param name="end" select="$breaks[1]"/>
        </xsl:call-template>
        <xsl:for-each select="$breaks">
          <xsl:variable name="index" select="position()"/>
          <xsl:call-template name="fill-in-line">
            <xsl:with-param name="nodes" select="$fragment/node()"/>
            <xsl:with-param name="start" select="."/>
            <xsl:with-param name="end" select="$breaks[$index + 1]"/>
          </xsl:call-template>
        </xsl:for-each>
      </xsl:when>
      <xsl:otherwise><xsl:copy-of select="$prefix"/><xsl:apply-templates/></xsl:otherwise>
    </xsl:choose>
  </xsl:template>

  <xsl:template name="fill-in-line">
    <xsl:param name="nodes"/>
    <xsl:param name="start" select="/.."/>
    <xsl:param name="end" select="/.."/>
    <xsl:variable name="line">
      <xsl:apply-templates select="$nodes" mode="fill-in-fragment">
        <xsl:with-param name="start" select="$start"/>
        <xsl:with-param name="end" select="$end"/>
      </xsl:apply-templates>
    </xsl:variable>
    <xsl:variable name="content" select="exsl:node-set($line)"/>
    <fo:block text-align-last="relative">
      <xsl:if test="$start"><xsl:attribute name="text-indent">0</xsl:attribute></xsl:if>
      <xsl:if test="$content//fo:leader[@leader-length.maximum='100%'][not(ancestor::fo:footnote or ancestor::fo:inline-container)]">
        <xsl:attribute name="text-align-last">justify</xsl:attribute>
      </xsl:if>
      <xsl:copy-of select="$content/node()"/>
      <xsl:if test="not(normalize-space($content)) and not($content//fo:leader or $content//fo:external-graphic or $content//fo:character or $content//fo:footnote)">
        <fo:character character="&#160;"/>
      </xsl:if>
    </fo:block>
  </xsl:template>

  <!-- Each leaf belongs to exactly one start/end interval. Node-set unions
       compare document order without reverse axes, which stock Xalan does not
       reliably evaluate on a result-tree fragment. Wrappers keep their FO
       properties, even when formatting spans an explicit line break. -->
  <xsl:template match="node()" mode="fill-in-fragment">
    <xsl:param name="start"/>
    <xsl:param name="end"/>
    <xsl:if test="not(self::field:break) and descendant-or-self::node()[not(self::field:break)][self::text() or self::*[not(node())]][not($start) or generate-id(($start | .)[1]) = generate-id($start)][not($end) or generate-id(($end | .)[last()]) = generate-id($end)]">
      <xsl:choose>
        <xsl:when test="self::text()"><xsl:copy/></xsl:when>
        <xsl:otherwise>
          <xsl:copy>
            <xsl:copy-of select="@*[namespace-uri() != 'urn:indigo:fill-in']"/>
            <!-- The surrounding field line stretches; independent note and
                 reference areas retain ordinary last-line word spacing. -->
            <xsl:if test="(self::fo:footnote-body or self::fo:block-container) and not(@text-align-last)">
              <xsl:attribute name="text-align-last">relative</xsl:attribute>
            </xsl:if>
            <xsl:apply-templates select="node()" mode="fill-in-fragment">
              <xsl:with-param name="start" select="$start"/>
              <xsl:with-param name="end" select="$end"/>
            </xsl:apply-templates>
          </xsl:copy>
        </xsl:otherwise>
      </xsl:choose>
    </xsl:if>
  </xsl:template>
</xsl:stylesheet>

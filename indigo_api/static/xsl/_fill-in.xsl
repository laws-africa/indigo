<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
                xmlns:akn="http://docs.oasis-open.org/legaldocml/ns/akn/3.0">
  <!-- Rendering must succeed for odd source markup. Ignore unsupported widths
       for layout and use a fixed 2em blank where a flexible field cannot safely
       end a line. html_akn.xsl keeps an inline copy for browser use; keep both
       helper copies' width, ownership and placement rules in sync. -->
  <xsl:template name="fill-in-width">
    <xsl:variable name="width" select="normalize-space(@width)"/>
    <xsl:variable name="unit" select="substring($width, string-length($width) - 1)"/>
    <xsl:variable name="length" select="substring($width, 1, string-length($width) - 2)"/>
    <xsl:if test="($unit='em' or $unit='mm' or $unit='cm' or $unit='pt') and number($length) &gt; 0 and number($length) - number($length) = 0 and translate($length, '0123456789.', '') = '' and substring($length, string-length($length)) != '.'">
      <xsl:value-of select="$width"/>
    </xsl:if>
  </xsl:template>

  <!-- Return the source ID of the nearest line owner. Only a supported width
       makes a content field a boundary; invalid-width wrappers stay inline.
       Never borrow an owner outside a note body, table cell or structural quotation. -->
  <xsl:template name="fill-in-line-owner">
    <xsl:for-each select="parent::*">
      <xsl:choose>
        <xsl:when test="self::akn:p or self::akn:listIntroduction or self::akn:listWrapUp">
          <xsl:value-of select="generate-id()"/>
        </xsl:when>
        <xsl:when test="self::akn:authorialNote or self::akn:td or self::akn:th or self::akn:embeddedStructure"/>
        <xsl:when test="self::akn:fillIn">
          <xsl:variable name="width"><xsl:call-template name="fill-in-width"/></xsl:variable>
          <xsl:choose>
            <xsl:when test="string($width) != ''"><xsl:value-of select="generate-id()"/></xsl:when>
            <xsl:otherwise><xsl:call-template name="fill-in-line-owner"/></xsl:otherwise>
          </xsl:choose>
        </xsl:when>
        <xsl:otherwise><xsl:call-template name="fill-in-line-owner"/></xsl:otherwise>
      </xsl:choose>
    </xsl:for-each>
  </xsl:template>

  <!-- Walk the source tree explicitly, stopping at the owning boundary. A
       nested note has its own text scope; its body must not count as trailing
       text after a blank in the containing paragraph. -->
  <xsl:template name="fill-in-following-line-content">
    <xsl:param name="owner"/>
    <xsl:choose>
      <xsl:when test="following-sibling::node()">
        <xsl:for-each select="following-sibling::node()[1]">
          <xsl:call-template name="fill-in-inspect-line-node"><xsl:with-param name="owner" select="$owner"/></xsl:call-template>
        </xsl:for-each>
      </xsl:when>
      <xsl:when test="parent::*[generate-id() != string($owner)]">
        <xsl:for-each select="parent::*">
          <xsl:call-template name="fill-in-following-line-content"><xsl:with-param name="owner" select="$owner"/></xsl:call-template>
        </xsl:for-each>
      </xsl:when>
    </xsl:choose>
  </xsl:template>

  <xsl:template name="fill-in-inspect-line-node">
    <xsl:param name="owner"/>
    <xsl:choose>
      <xsl:when test="self::akn:br">break</xsl:when>
      <xsl:when test="self::text()[normalize-space()] or self::akn:fillIn or self::akn:img">content</xsl:when>
      <xsl:when test="node() and not(self::akn:authorialNote or self::akn:td or self::akn:th or self::akn:embeddedStructure or self::akn:p or self::akn:listIntroduction or self::akn:listWrapUp)">
        <xsl:for-each select="node()[1]">
          <xsl:call-template name="fill-in-inspect-line-node"><xsl:with-param name="owner" select="$owner"/></xsl:call-template>
        </xsl:for-each>
      </xsl:when>
      <xsl:otherwise>
        <xsl:call-template name="fill-in-following-line-content"><xsl:with-param name="owner" select="$owner"/></xsl:call-template>
      </xsl:otherwise>
    </xsl:choose>
  </xsl:template>

  <xsl:template name="fill-in-is-flexible">
    <xsl:variable name="width"><xsl:call-template name="fill-in-width"/></xsl:variable>
    <xsl:if test="string($width) = '' and not(normalize-space()) and not(*)">
      <xsl:variable name="owner"><xsl:call-template name="fill-in-line-owner"/></xsl:variable>
      <xsl:if test="string($owner) != ''">
        <xsl:variable name="later">
          <xsl:call-template name="fill-in-following-line-content"><xsl:with-param name="owner" select="$owner"/></xsl:call-template>
        </xsl:variable>
        <xsl:if test="string($later) != 'content'">1</xsl:if>
      </xsl:if>
    </xsl:if>
  </xsl:template>

  <!-- Called on a possible owner. Return nonempty only for its own flexible
       descendants, excluding blanks bounded by a nested field or note. -->
  <xsl:template name="fill-in-has-flexible-fields">
    <xsl:if test="self::akn:p or self::akn:listIntroduction or self::akn:listWrapUp or self::akn:fillIn">
      <xsl:variable name="width"><xsl:if test="self::akn:fillIn"><xsl:call-template name="fill-in-width"/></xsl:if></xsl:variable>
      <xsl:if test="not(self::akn:fillIn) or string($width) != ''">
        <xsl:variable name="owner" select="generate-id()"/>
        <xsl:for-each select=".//akn:fillIn[not(normalize-space()) and not(*)]">
          <xsl:variable name="candidate-owner"><xsl:call-template name="fill-in-line-owner"/></xsl:variable>
          <xsl:if test="string($candidate-owner) = $owner"><xsl:call-template name="fill-in-is-flexible"/></xsl:if>
        </xsl:for-each>
      </xsl:if>
    </xsl:if>
  </xsl:template>
</xsl:stylesheet>
